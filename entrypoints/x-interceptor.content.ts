import { buildPageUrl, parseBookmarksPayload } from '../src/core/x-parser';
import { isAbsTwimgJsUrl, isBookmarksGraphqlUrl, isBookmarksPath } from '../src/core/sync-utils';

// MAIN 世界脚本：拦截 x.com Bookmarks GraphQL 响应并复用请求模板沿 cursor 增量/深度翻页同步
export default defineContentScript({
  matches: ['https://x.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const TARGET_ORIGIN = window.location.origin;

    let port: MessagePort | null = null;
    const pendingOut: Record<string, unknown>[] = [];
    const post = (msg: Record<string, unknown>) => {
      if (port) {
        port.postMessage(msg);
      } else if (pendingOut.length < 200) {
        pendingOut.push(msg);
      }
    };

    let scriptsSent = false;
    const sendScripts = (force = false) => {
      if (scriptsSent && !force) return;
      scriptsSent = true;
      const urls = new Set<string>();
      document.querySelectorAll('script[src]').forEach((s) => urls.add((s as HTMLScriptElement).src));
      for (const e of performance.getEntriesByType('resource')) {
        if ((e as PerformanceResourceTiming).initiatorType === 'script') urls.add(e.name);
      }
      post({ type: 'scripts', urls: [...urls].filter(isAbsTwimgJsUrl) });
    };
    if (isBookmarksPath(window.location.pathname)) setTimeout(() => sendScripts(false), 4000);

    let batchSeq = 0;
    const pendingAcks = new Map<number, (ack: { added: number; total: number }) => void>();

    const postBookmarksWithAck = (items: unknown[]): Promise<{ added: number; total: number }> => {
      const batchId = ++batchSeq;
      return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
          pendingAcks.delete(batchId);
          resolve({ added: items.length, total: items.length });
        }, 8000);
        pendingAcks.set(batchId, (ack) => {
          clearTimeout(timer);
          pendingAcks.delete(batchId);
          resolve(ack);
        });
        post({ type: 'bookmarks', items, batchId });
      });
    };

    let lastItemsAt = 0;
    let capturedTotal = 0;
    let scrollTimer: number | null = null;
    let scrollAddedTotal = 0;

    const handleJson = (json: any) => {
      try {
        const { items } = parseBookmarksPayload(json);
        if (!items.length) return;
        sendScripts(false);
        lastItemsAt = Date.now();
        capturedTotal += items.length;
        if (scrollTimer !== null) {
          postBookmarksWithAck(items).then((ack) => {
            scrollAddedTotal += ack.added;
          });
        } else {
          post({ type: 'bookmarks', items });
        }
      } catch { /* ignore */ }
    };

    let template: { url: string; headers: Record<string, string> } | null = null;
    const normalizeHeaders = (h: any): Record<string, string> => {
      const out: Record<string, string> = {};
      if (h instanceof Headers) h.forEach((v, k) => { out[k] = v; });
      else if (Array.isArray(h)) for (const [k, v] of h) out[String(k).toLowerCase()] = String(v);
      else if (h && typeof h === 'object') for (const k of Object.keys(h)) out[k.toLowerCase()] = String(h[k]);
      delete out['host'];
      delete out['content-length'];
      return out;
    };

    const isBookmarksApi = (u: string) => isBookmarksGraphqlUrl(u, window.location.origin);
    const resolveAbsoluteUrl = (u: string): string => {
      try {
        return new URL(u, window.location.origin).toString();
      } catch {
        return u;
      }
    };

    const origFetch = window.fetch;
    window.fetch = async function (this: any, ...args: any[]) {
      const res = await origFetch.apply(this, args as any);
      try {
        const req = args[0];
        const url = typeof req === 'string' ? req : req instanceof URL ? req.href : (req as Request)?.url;
        const method = String(args[1]?.method || (req instanceof Request ? req.method : 'GET')).toUpperCase();
        if (url && method === 'GET' && isBookmarksApi(url) && res.ok) {
          const rawHeaders = args[1]?.headers ?? (req instanceof Request ? req.headers : undefined);
          template = { url: resolveAbsoluteUrl(url), headers: normalizeHeaders(rawHeaders) };
          res.clone().json().then(handleJson).catch(() => {});
        }
      } catch { /* ignore */ }
      return res;
    } as typeof window.fetch;

    const xhrMeta = new WeakMap<XMLHttpRequest, { url: string; method: string; headers: Record<string, string> }>();
    const origOpen = XMLHttpRequest.prototype.open;
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: any, ...rest: any[]) {
      xhrMeta.set(this, { url: String(url), method: String(method || 'GET').toUpperCase(), headers: {} });
      return (origOpen as any).call(this, method, url, ...rest);
    } as typeof XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
      const meta = xhrMeta.get(this);
      if (meta && typeof name === 'string') {
        meta.headers[name.toLowerCase()] = String(value);
      }
      return origSetHeader.call(this, name, value);
    };
    XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...args: any[]) {
      this.addEventListener('load', () => {
        try {
          const meta = xhrMeta.get(this);
          if (meta && meta.method === 'GET' && isBookmarksApi(meta.url) && this.status >= 200 && this.status < 300) {
            template = { url: resolveAbsoluteUrl(meta.url), headers: normalizeHeaders(meta.headers) };
            const json =
              this.responseType === 'json'
                ? this.response
                : (this.responseType === '' || this.responseType === 'text')
                  ? JSON.parse(this.responseText)
                  : null;
            if (json) handleJson(json);
          }
        } catch { /* ignore */ }
      });
      return origSend.apply(this, args as any);
    };

    const INCREMENTAL_STOP_PAGES = 2;
    let syncing = false;
    let stopRequested = false;
    let wakeSleep: (() => void) | null = null;

    const sleepAbortable = (ms: number) =>
      new Promise<void>((resolve) => {
        if (stopRequested) { resolve(); return; }
        const done = () => {
          if (wakeSleep === onAbort) wakeSleep = null;
          clearTimeout(timer);
          resolve();
        };
        const onAbort = () => done();
        wakeSleep = onAbort;
        const timer = window.setTimeout(done, ms);
      });

    const stopSync = () => {
      if (!syncing && scrollTimer === null) return;
      stopRequested = true;
      syncing = false;
      wakeSleep?.();
      if (scrollTimer !== null) {
        clearInterval(scrollTimer);
        scrollTimer = null;
        post({ type: 'sync-state', state: 'stopped', captured: capturedTotal, added: scrollAddedTotal, mode: 'scroll', pages: 0 });
      }
    };

    const scrollSync = () => {
      scrollAddedTotal = 0;
      post({ type: 'sync-state', state: 'start', mode: 'scroll' });
      const started = Date.now();
      lastItemsAt = started;
      scrollTimer = window.setInterval(() => {
        if (stopRequested) {
          if (scrollTimer !== null) { clearInterval(scrollTimer); scrollTimer = null; }
          syncing = false;
          post({ type: 'sync-state', state: 'stopped', captured: capturedTotal, added: scrollAddedTotal, mode: 'scroll', pages: 0 });
          return;
        }
        if (document.body) window.scrollTo(0, document.body.scrollHeight);
        const now = Date.now();
        if ((now - lastItemsAt > 8000 && now - started > 10000) || now - started > 15 * 60 * 1000) {
          if (scrollTimer !== null) { clearInterval(scrollTimer); scrollTimer = null; }
          syncing = false;
          post({ type: 'sync-state', state: 'done', captured: capturedTotal, added: scrollAddedTotal, mode: 'scroll', pages: 0, stoppedEarly: false });
        }
      }, 1200);
    };

    const deepSync = async (full = false) => {
      let delegatedToScroll = false;
      let pages = 0;
      let captured = 0;
      let added = 0;
      let stoppedEarly = false;
      let abortedReason: 'rate-limit' | 'network' | 'graphql' | null = null;
      try {
        post({ type: 'sync-state', state: 'start', mode: 'deep' });
        sendScripts(true);
        if (!template) window.scrollBy(0, window.innerHeight);
        for (let i = 0; i < 24 && !template && !stopRequested; i++) await sleepAbortable(500);
        if (stopRequested) {
          post({ type: 'sync-state', state: 'stopped', captured, added, mode: 'deep', pages });
          return;
        }
        if (!template) { delegatedToScroll = true; scrollSync(); return; }

        let cursor: string | null = null;
        let retries = 0;
        let emptyPages = 0;
        let knownPages = 0;

        while (pages < 500 && syncing && !stopRequested) {
          let res: Response;
          try {
            res = await origFetch(buildPageUrl(template.url, cursor), {
              headers: template.headers,
              credentials: 'include',
            });
          } catch {
            abortedReason = 'network';
            break;
          }
          if (stopRequested) break;
          if (res.status === 429) {
            if (++retries > 3) { abortedReason = 'rate-limit'; break; }
            const resetEpoch = Number(res.headers.get('x-rate-limit-reset'));
            const headerDelta = Number.isFinite(resetEpoch) ? Math.ceil(resetEpoch - Date.now() / 1000) : NaN;
            const waitSeconds = Number.isFinite(headerDelta) && headerDelta >= 15 && headerDelta <= 120 ? headerDelta : 60;
            post({
              type: 'sync-state',
              state: 'waiting',
              reasonCode: 'rate-limit',
              waitSeconds,
              retryAt: Date.now() + waitSeconds * 1000,
              captured,
              added,
              pages,
            });
            await sleepAbortable(waitSeconds * 1000);
            if (stopRequested || !syncing) break;
            continue;
          }
          if (!res.ok) { delegatedToScroll = true; scrollSync(); return; }
          const json = await res.json().catch(() => null);
          if (!json || json.errors) { abortedReason = 'graphql'; break; }

          retries = 0;
          const { items, bottom } = parseBookmarksPayload(json);
          if (items.length) {
            emptyPages = 0;
            captured += items.length;
            const ack = await postBookmarksWithAck(items);
            added += ack.added;
            if (!full && ack.added === 0) {
              knownPages++;
            } else {
              knownPages = 0;
            }
          } else {
            emptyPages++;
          }
          post({ type: 'sync-state', state: 'progress', pages: ++pages, captured, added });
          if (stopRequested) break;
          if (!full && knownPages >= INCREMENTAL_STOP_PAGES) {
            stoppedEarly = true;
            break;
          }
          if (!bottom || bottom === cursor || emptyPages >= 3) {
            break;
          }
          cursor = bottom;
          const rawRem = res.headers.get('x-rate-limit-remaining');
          const rem = rawRem !== null && rawRem !== '' ? Number(rawRem) : NaN;
          await sleepAbortable(Number.isFinite(rem) && rem <= 10 ? 1200 + Math.random() * 800 : 350 + Math.random() * 350);
        }
        if (stopRequested) {
          post({ type: 'sync-state', state: 'stopped', captured, added, mode: 'deep', pages });
        } else if (abortedReason) {
          post({ type: 'sync-state', state: 'error', reasonCode: abortedReason, captured, added, mode: 'deep', pages });
        } else {
          post({ type: 'sync-state', state: 'done', captured, added, mode: 'deep', pages, stoppedEarly });
        }
      } catch {
        if (stopRequested) {
          post({ type: 'sync-state', state: 'stopped', captured, added, mode: 'deep', pages });
        } else {
          post({ type: 'sync-state', state: 'error', reasonCode: 'network', captured, added, mode: 'deep', pages });
        }
      } finally {
        if (!delegatedToScroll) syncing = false;
      }
    };

    const handleBridgeMessage = (data: any) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'bookmarks-ack' && typeof data.batchId === 'number') {
        pendingAcks.get(data.batchId)?.({
          added: Number(data.added) || 0,
          total: Number(data.total) || 0,
        });
      } else if (data.type === 'start-sync' && !syncing) {
        syncing = true;
        stopRequested = false;
        capturedTotal = 0;
        deepSync(Boolean(data.full));
      } else if (data.type === 'stop-sync') {
        stopSync();
      }
    };

    const onHandshake = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== TARGET_ORIGIN || e.data?.source !== 'x-bt-bridge') return;
      if (e.data.type === 'ping' && !port) {
        window.postMessage({ source: 'x-bt-interceptor', type: 'ready' }, TARGET_ORIGIN);
      } else if (e.data.type === 'connect' && !port && e.ports?.[0]) {
        port = e.ports[0];
        window.removeEventListener('message', onHandshake);
        port.onmessage = (pe) => handleBridgeMessage(pe.data);
        port.start();
        for (const msg of pendingOut.splice(0)) port.postMessage(msg);
        port.postMessage({ type: 'connected' });
      }
    };
    window.addEventListener('message', onHandshake);
    window.postMessage({ source: 'x-bt-interceptor', type: 'ready' }, TARGET_ORIGIN);
  },
});
