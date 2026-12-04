import {
  detectDefaultLocale,
  formatMsg,
  LOCALE_STORAGE_KEY,
  messages,
  normalizeLocale,
  type Locale,
} from '../src/i18n/messages';

type OverlayPhase = 'idle' | 'start' | 'progress' | 'waiting' | 'error' | 'done';

const OVERLAY_CSS = `
  :host {
    all: initial;
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 2147483647;
    display: block;
  }
  *, *::before, *::after { box-sizing: border-box; }
  .card {
    background: rgba(15, 20, 25, 0.92);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: #f4f4f5;
    padding: 14px 16px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    width: 276px;
    font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.38);
  }
  .header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .dot {
    width: 8px; height: 8px; border-radius: 9999px;
    background: #38bdf8; flex-shrink: 0;
    box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.22);
  }
  .status {
    font-weight: 600; font-size: 13px; color: #fff;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .close {
    background: transparent; border: 0; color: rgba(255, 255, 255, 0.5);
    cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 4px; border-radius: 6px;
  }
  .close:hover { color: rgba(255, 255, 255, 0.85); }
  .count { margin-top: 6px; font-size: 12px; color: #a1a1aa; font-variant-numeric: tabular-nums; }
  .action {
    display: none; margin-top: 12px; width: 100%; background: #fff; color: #09090b;
    border: 0; border-radius: 10px; padding: 8px 0; cursor: pointer;
    font-size: 13px; font-weight: 600; transition: opacity 0.15s;
  }
  .action:hover { opacity: 0.9; }
`;

export default defineContentScript({
  matches: ['https://x.com/*'],
  runAt: 'document_start',
  main() {
    const TARGET_ORIGIN = window.location.origin;
    let port: MessagePort | null = null;
    const postToPage = (msg: Record<string, unknown>) => {
      port?.postMessage(msg);
    };

    const isBookmarksPath = () => /^\/i\/(bookmarks|history)(?:\/|$)/.test(window.location.pathname);
    let lastCt0 = '';
    const sendMeta = () => {
      const m = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/);
      const ct0 = m ? decodeURIComponent(m[1]) : '';
      if (ct0 && ct0 !== lastCt0) {
        lastCt0 = ct0;
        chrome.runtime.sendMessage({ kind: 'meta', ct0 }).catch(() => {});
      }
    };
    if (isBookmarksPath()) sendMeta();
    window.addEventListener('focus', () => { if (isBookmarksPath()) sendMeta(); });

    let locale: Locale = detectDefaultLocale();
    const t = () => messages[locale];

    let overlayHost: HTMLDivElement | null = null;
    let dot: HTMLSpanElement | null = null;
    let countEl: HTMLDivElement | null = null;
    let statusEl: HTMLSpanElement | null = null;
    let closeBtn: HTMLButtonElement | null = null;
    let actionBtn: HTMLButtonElement | null = null;
    let syncActive = false;
    let captured = 0;
    let interceptorReady = false;
    let pendingSync = false;

    let overlayPhase: OverlayPhase = 'idle';
    let lastPages = 0;
    let lastShownCount = 0;
    let lastReasonCode = '';
    let lastReason = '';

    const renderOverlayText = () => {
      if (!overlayHost) return;
      if (closeBtn) closeBtn.title = t().overlayHideTitle;
      if (actionBtn) actionBtn.textContent = t().startTriaging;
      if (overlayPhase === 'start') {
        if (statusEl) statusEl.textContent = t().overlaySyncing;
        if (countEl) countEl.textContent = formatMsg(t().overlayFetched, { n: lastShownCount });
      } else if (overlayPhase === 'progress') {
        if (statusEl) statusEl.textContent = t().overlaySyncing;
        if (countEl) countEl.textContent = formatMsg(t().overlayProgress, { n: lastShownCount, p: lastPages });
      } else if (overlayPhase === 'waiting') {
        if (statusEl) {
          statusEl.textContent = lastReasonCode === 'rate-limit' ? t().overlayRateLimit : (lastReason || t().overlayWaiting);
        }
      } else if (overlayPhase === 'error') {
        if (statusEl) {
          statusEl.textContent = lastReasonCode === 'rate-limit' ? t().overlayRateLimitStopped : t().overlayError;
        }
        if (countEl) countEl.textContent = formatMsg(t().overlaySyncedTotal, { n: lastShownCount });
      } else if (overlayPhase === 'done') {
        if (statusEl) statusEl.textContent = t().overlayDone;
        if (countEl) countEl.textContent = formatMsg(t().overlaySyncedTotal, { n: lastShownCount });
      }
    };

    chrome.storage.local.get(LOCALE_STORAGE_KEY).then((r) => {
      const saved = normalizeLocale(r[LOCALE_STORAGE_KEY]);
      if (saved) { locale = saved; renderOverlayText(); }
    }).catch(() => {});

    chrome.storage.onChanged.addListener((changes, area) => {
      const next = area === 'local' ? normalizeLocale(changes[LOCALE_STORAGE_KEY]?.newValue) : null;
      if (!next) return;
      locale = next;
      renderOverlayText();
    });

    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
      const el = document.createElement(tag);
      el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };

    const setDot = (bg: string, rgb: string) => {
      if (!dot) return;
      dot.style.background = bg;
      dot.style.boxShadow = `0 0 0 3px rgba(${rgb},0.22)`;
    };

    const ensureOverlay = () => {
      if (overlayHost) { overlayHost.style.display = 'block'; return; }
      overlayHost = document.createElement('div');
      overlayHost.id = 'marksweep-overlay-host';
      const shadow = overlayHost.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = OVERLAY_CSS;

      const card = mk('div', 'card');
      const header = mk('div', 'header');
      const titleWrap = mk('div', 'title-wrap');
      dot = mk('span', 'dot');
      statusEl = mk('span', 'status', t().overlaySyncing);
      closeBtn = mk('button', 'close', '×');
      closeBtn.type = 'button';
      closeBtn.title = t().overlayHideTitle;
      closeBtn.onclick = () => { if (overlayHost) overlayHost.style.display = 'none'; };
      titleWrap.append(dot, statusEl);
      header.append(titleWrap, closeBtn);

      countEl = mk('div', 'count', formatMsg(t().overlayFetched, { n: 0 }));
      actionBtn = mk('button', 'action', t().startTriaging);
      actionBtn.type = 'button';
      actionBtn.onclick = () => chrome.runtime.sendMessage({ kind: 'open-triage' }).catch(() => {});

      card.append(header, countEl, actionBtn);
      shadow.append(style, card);

      const attach = () => document.body?.appendChild(overlayHost!);
      if (document.body) attach();
      else document.addEventListener('DOMContentLoaded', attach);
    };

    const dispatchStartSync = () => {
      pendingSync = false;
      postToPage({ type: 'start-sync' });
    };

    const handleInterceptorMessage = (data: any) => {
      if (!data || typeof data !== 'object') return;
      const { type, ...rest } = data;
      if (type === 'connected') {
        interceptorReady = true;
        if (pendingSync) dispatchStartSync();
      } else if (type === 'bookmarks') {
        sendMeta();
        const batchId = typeof rest.batchId === 'number' ? rest.batchId : null;
        chrome.runtime.sendMessage({ kind: 'bookmarks-batch', items: rest.items })
          .then((res) => {
            if (batchId !== null) {
              postToPage({
                type: 'bookmarks-ack',
                batchId,
                added: Number(res?.added) || 0,
                total: Number(res?.total) || (rest.items || []).length,
              });
            }
          })
          .catch(() => {
            if (batchId !== null) {
              postToPage({ type: 'bookmarks-ack', batchId, added: (rest.items || []).length, total: (rest.items || []).length });
            }
          });
        if (syncActive) {
          captured += (rest.items || []).length;
          if (overlayPhase === 'start') {
            lastShownCount = captured;
            renderOverlayText();
          }
        }
      } else if (type === 'scripts') {
        chrome.runtime.sendMessage({ kind: 'scripts', urls: rest.urls }).catch(() => {});
      } else if (type === 'sync-state') {
        if (rest.state === 'start' || rest.state === 'done' || rest.state === 'error') ensureOverlay();
        if (rest.state === 'start') {
          syncActive = true;
          captured = 0;
          overlayPhase = 'start';
          lastShownCount = 0;
          lastPages = 0;
          lastReasonCode = '';
          lastReason = '';
          if (actionBtn) actionBtn.style.display = 'none';
          setDot('#38bdf8', '56,189,248');
          renderOverlayText();
        } else if (rest.state === 'progress') {
          overlayPhase = 'progress';
          lastShownCount = Number(rest.captured) || 0;
          lastPages = Number(rest.pages) || 0;
          setDot('#38bdf8', '56,189,248');
          renderOverlayText();
        } else if (rest.state === 'waiting') {
          ensureOverlay();
          overlayPhase = 'waiting';
          lastReasonCode = String(rest.reasonCode || '');
          lastReason = String(rest.reason || '');
          setDot('#f59e0b', '245,158,11');
          renderOverlayText();
        } else if (rest.state === 'error') {
          syncActive = false;
          overlayPhase = 'error';
          lastReasonCode = String(rest.reasonCode || '');
          lastShownCount = Number(rest.captured) || captured;
          setDot('#f43f5e', '244,63,94');
          renderOverlayText();
          if (actionBtn) actionBtn.style.display = 'block';
        } else if (rest.state === 'done') {
          syncActive = false;
          overlayPhase = 'done';
          lastShownCount = Number(rest.captured) || captured;
          setDot('#10b981', '16,185,129');
          renderOverlayText();
          if (actionBtn) actionBtn.style.display = 'block';
        }
      }
    };

    const onHandshake = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== TARGET_ORIGIN || e.data?.source !== 'x-bt-interceptor') return;
      if (e.data.type === 'ready' && !port) {
        const channel = new MessageChannel();
        port = channel.port1;
        window.removeEventListener('message', onHandshake);
        port.onmessage = (pe) => handleInterceptorMessage(pe.data);
        port.start();
        window.postMessage({ source: 'x-bt-bridge', type: 'connect' }, TARGET_ORIGIN, [channel.port2]);
      }
    };
    window.addEventListener('message', onHandshake);

    const triggerSync = () => {
      sendMeta();
      if (interceptorReady && port) {
        dispatchStartSync();
      } else {
        pendingSync = true;
        if (!port) window.postMessage({ source: 'x-bt-bridge', type: 'ping' }, TARGET_ORIGIN);
      }
    };
    chrome.runtime.onMessage.addListener((m) => { if (m?.kind === 'start-sync') triggerSync(); });
    chrome.runtime.sendMessage({ kind: 'check-sync' }).then((r) => { if (r?.sync) triggerSync(); }).catch(() => {});
    window.postMessage({ source: 'x-bt-bridge', type: 'ping' }, TARGET_ORIGIN);
  },
});
