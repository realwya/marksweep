import { buildPageUrl, parseBookmarksPayload } from '../src/core/x-parser';
import {
  extractCursorFromUrl,
  hasFatalGraphqlErrors,
  isAbsTwimgJsUrl,
  isBookmarksGraphqlUrl,
  isBookmarksPath,
  isBookmarksTemplateUrl,
} from '../src/core/sync-utils';
import type { TweetContent } from '../src/core/types';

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

    let ssrFirstPage: { items: TweetContent[]; bottom: string | null; consumed: boolean } | null = null;
    const interceptedPages = new Map<string, { items: TweetContent[]; bottom: string | null }>();

    // X x-web (TanStack Router SSR streaming) embeds page 1 inline and hydrates via JSON.parse without firing fetch/XHR
    const origJsonParse = JSON.parse;
    JSON.parse = function (this: JSON, text: string, reviver?: (this: any, key: string, value: any) => any) {
      const parsed = origJsonParse.call(this, text, reviver);
      try {
        if (
          !ssrFirstPage &&
          typeof text === 'string' &&
          text.length > 200 &&
          text.includes('bookmark_timeline') &&
          isBookmarksPath(window.location.pathname) &&
          parsed &&
          typeof parsed === 'object'
        ) {
          const { items, bottom } = parseBookmarksPayload(parsed);
          if (items.length > 0) {
            ssrFirstPage = { items, bottom, consumed: false };
            sendScripts(false);
          }
        }
      } catch { /* ignore */ }
      return parsed;
    } as typeof JSON.parse;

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
    const captureTemplate = (rawUrl: string, rawHeaders: unknown): string => {
      let absUrl = rawUrl;
      try {
        absUrl = new URL(rawUrl, window.location.origin).toString();
      } catch { /* keep rawUrl */ }
      if (isBookmarksTemplateUrl(absUrl, window.location.origin)) {
        template = { url: absUrl, headers: normalizeHeaders(rawHeaders) };
      }
      return absUrl;
    };

    let syncing = false;
    let stopRequested = false;
    let wakeSleep: (() => void) | null = null;

    const handleJson = (json: any, reqUrl?: string) => {
      try {
        const { items, bottom } = parseBookmarksPayload(json);
        if (!items.length) return;
        sendScripts(false);
        if (syncing) {
          const cacheKey = reqUrl ? (extractCursorFromUrl(reqUrl, window.location.origin) ?? '') : '';
          interceptedPages.set(cacheKey, { items, bottom });
        } else {
          post({ type: 'bookmarks', items });
        }
      } catch { /* ignore */ }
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
          const absUrl = captureTemplate(url, rawHeaders);
          res.clone().json().then((json) => handleJson(json, absUrl)).catch(() => {});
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
            const absUrl = captureTemplate(meta.url, meta.headers);
            const json =
              this.responseType === 'json'
                ? this.response
                : (this.responseType === '' || this.responseType === 'text')
                  ? origJsonParse(this.responseText)
                  : null;
            if (json) handleJson(json, absUrl);
          }
        } catch { /* ignore */ }
      });
      return origSend.apply(this, args as any);
    };

    const INCREMENTAL_STOP_PAGES = 2;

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
      if (!syncing) return;
      stopRequested = true;
      syncing = false;
      wakeSleep?.();
    };

    const waitForTemplateOrSsr = async (allowSsr: boolean, maxScrollMs: number): Promise<void> => {
      const hasReady = () => Boolean(template || (allowSsr && ssrFirstPage && !ssrFirstPage.consumed));
      if (hasReady()) return;

      // Give initial page load a brief window before jumping scroll position
      for (let i = 0; i < 10 && !hasReady() && !stopRequested; i++) {
        await sleepAbortable(250);
      }
      if (hasReady() || stopRequested) return;

      // Scroll to bottom to trigger Relay BookmarkTimeline page-2 request when SSR hydrated page 1
      let didScroll = false;
      const start = Date.now();
      let lastScrollAt = 0;
      while (!hasReady() && !stopRequested && Date.now() - start < maxScrollMs) {
        const now = Date.now();
        if (now - lastScrollAt >= 1000 && document.body) {
          window.scrollTo(0, document.body.scrollHeight);
          didScroll = true;
          lastScrollAt = now;
        }
        await sleepAbortable(250);
      }
      if (didScroll && template) {
        window.scrollTo(0, 0);
      }
    };

    const deepSync = async (full = false) => {
      let pages = 0;
      let captured = 0;
      let added = 0;
      let stoppedEarly = false;
      let abortedReason: 'rate-limit' | 'network' | 'graphql' | 'no-template' | null = null;
      interceptedPages.clear();

      const emitState = (state: string, extra?: Record<string, unknown>) =>
        post({ type: 'sync-state', state, captured, added, pages, ...extra });

      let cursor: string | null = null;
      let retries = 0;
      let emptyPages = 0;
      let knownPages = 0;

      const commitPage = async (items: TweetContent[]) => {
        if (items.length) {
          emptyPages = 0;
          captured += items.length;
          const ack = await postBookmarksWithAck(items);
          added += ack.added;
          knownPages = !full && ack.added === 0 ? knownPages + 1 : 0;
        } else {
          emptyPages++;
        }
        pages++;
        emitState('progress');
      };

      try {
        emitState('start');
        sendScripts(true);

        await waitForTemplateOrSsr(true, 10_000);

        // Step 1: Consume SSR-hydrated first page (newest bookmarks) before requesting page 2
        let skipPagination = false;
        if (!stopRequested && !template && ssrFirstPage && !ssrFirstPage.consumed) {
          ssrFirstPage.consumed = true;
          await commitPage(ssrFirstPage.items);
          cursor = ssrFirstPage.bottom;
          if (!stopRequested && cursor) {
            await waitForTemplateOrSsr(false, 6_000);
          }
          // Users with <= 20 bookmarks never trigger a page-2 request, so finish cleanly with SSR page 1
          if (!cursor || !template) {
            skipPagination = true;
          }
        }

        if (!stopRequested && !skipPagination && !template) {
          abortedReason = 'no-template';
          skipPagination = true;
        }

        // Step 2: Replay BookmarkTimeline/Bookmarks cursor pages (reusing any intercepted cache hit)
        while (!skipPagination && pages < 500 && syncing && !stopRequested) {
          const cacheKey = cursor ?? '';
          const cached = interceptedPages.get(cacheKey);
          let items: TweetContent[];
          let bottom: string | null;
          let rawRem: string | null = null;
          let usedCache = false;

          if (cached) {
            interceptedPages.delete(cacheKey);
            items = cached.items;
            bottom = cached.bottom;
            usedCache = true;
          } else {
            let res: Response;
            try {
              res = await origFetch(buildPageUrl(template!.url, cursor), {
                headers: template!.headers,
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
              emitState('waiting', {
                reasonCode: 'rate-limit',
                waitSeconds,
                retryAt: Date.now() + waitSeconds * 1000,
              });
              await sleepAbortable(waitSeconds * 1000);
              if (stopRequested || !syncing) break;
              continue;
            }
            if (!res.ok) {
              abortedReason = 'network';
              break;
            }
            const json = await res.json().catch(() => null);
            const parsed = json ? parseBookmarksPayload(json) : { items: [], bottom: null };
            if (hasFatalGraphqlErrors(json, parsed.items.length, parsed.bottom)) {
              abortedReason = 'graphql';
              break;
            }
            retries = 0;
            items = parsed.items;
            bottom = parsed.bottom;
            rawRem = res.headers.get('x-rate-limit-remaining');
          }

          await commitPage(items);
          if (stopRequested) break;
          if (!full && knownPages >= INCREMENTAL_STOP_PAGES) {
            stoppedEarly = true;
            break;
          }
          if (!bottom || bottom === cursor || emptyPages >= 3) {
            break;
          }
          cursor = bottom;
          if (!usedCache) {
            const rem = rawRem !== null && rawRem !== '' ? Number(rawRem) : NaN;
            await sleepAbortable(Number.isFinite(rem) && rem <= 10 ? 1200 + Math.random() * 800 : 350 + Math.random() * 350);
          }
        }
      } catch {
        abortedReason = 'network';
      } finally {
        if (stopRequested) {
          emitState('stopped');
        } else if (abortedReason) {
          emitState('error', { reasonCode: abortedReason });
        } else {
          emitState('done', { stoppedEarly });
        }
        syncing = false;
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
