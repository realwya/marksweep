import {
  detectDefaultLocale,
  formatMsg,
  LOCALE_STORAGE_KEY,
  messages,
  normalizeLocale,
  type Locale,
} from '../src/i18n/messages';
import type { SyncPhase } from '../src/core/types';
import { isActiveSyncPhase, isBookmarksPath } from '../src/core/sync-utils';

const OVERLAY_CSS = `
  :host {
    all: initial;
    position: fixed;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 2147483647;
    display: block;
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  *, *::before, *::after { box-sizing: border-box; }
  @keyframes ms-enter {
    from { opacity: 0; transform: translateY(-10px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes ms-pulse {
    0%, 100% { box-shadow: 0 0 0 3px var(--dot-ring, rgba(56, 189, 248, 0.25)); }
    50% { box-shadow: 0 0 0 6px rgba(56, 189, 248, 0.08); }
  }
  @keyframes ms-indeterminate {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(260%); }
  }
  .card {
    pointer-events: auto;
    background: rgba(15, 20, 25, 0.94);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    color: #f4f4f5;
    padding: 13px 16px 14px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    width: min(400px, calc(100vw - 32px));
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.36), 0 0 0 1px rgba(0, 0, 0, 0.08);
    animation: ms-enter 0.24s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .title-wrap { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
  .dot {
    width: 8px; height: 8px; border-radius: 9999px;
    background: #38bdf8; flex-shrink: 0;
    --dot-ring: rgba(56, 189, 248, 0.25);
    box-shadow: 0 0 0 3px var(--dot-ring);
    transition: background 0.2s ease;
  }
  .dot.pulsing { animation: ms-pulse 1.8s ease-in-out infinite; }
  .status {
    font-weight: 600; font-size: 13.5px; color: #fff;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .controls { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .stop-btn {
    display: none;
    background: rgba(255, 255, 255, 0.1);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #e4e4e7;
    cursor: pointer;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1;
    padding: 5px 10px;
    border-radius: 8px;
    user-select: none;
    transition: background 0.15s, color 0.15s;
  }
  .stop-btn:hover { background: rgba(244, 63, 94, 0.24); border-color: rgba(244, 63, 94, 0.4); color: #fff; }
  .close {
    background: transparent; border: 0; color: rgba(255, 255, 255, 0.55);
    cursor: pointer; font-size: 16px; line-height: 1; padding: 3px 6px; border-radius: 7px;
    user-select: none; transition: background 0.15s, color 0.15s;
  }
  .close:hover { background: rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.92); }
  .count {
    margin-top: 6px;
    font-size: 12.5px;
    color: #a1a1aa;
    font-variant-numeric: tabular-nums;
    padding-left: 17px;
  }
  .progress-track {
    margin-top: 10px;
    height: 3px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    border-radius: 9999px;
    background: #38bdf8;
    width: 100%;
    transition: width 0.35s ease, background 0.25s ease;
  }
  .progress-bar.indeterminate {
    width: 38%;
    animation: ms-indeterminate 1.4s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  .actions {
    display: none;
    margin-top: 12px;
    gap: 8px;
    align-items: center;
  }
  .btn-primary {
    flex: 1;
    background: #fff;
    color: #09090b;
    border: 0;
    border-radius: 10px;
    padding: 8px 14px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    user-select: none;
    transition: opacity 0.15s, transform 0.12s;
  }
  .btn-primary:hover { opacity: 0.92; }
  .btn-primary:active { transform: scale(0.985); }
  .btn-secondary {
    display: none;
    background: rgba(255, 255, 255, 0.1);
    color: #f4f4f5;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 10px;
    padding: 8px 13px;
    cursor: pointer;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    user-select: none;
    transition: background 0.15s, transform 0.12s;
  }
  .btn-secondary:hover { background: rgba(255, 255, 255, 0.18); }
  .btn-secondary:active { transform: scale(0.985); }
  .pill {
    display: none;
    pointer-events: auto;
    align-items: center;
    gap: 8px;
    background: rgba(15, 20, 25, 0.92);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    color: #f4f4f5;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 9999px;
    padding: 7px 14px;
    cursor: pointer;
    font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-variant-numeric: tabular-nums;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
    user-select: none;
    animation: ms-enter 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    transition: background 0.15s, transform 0.15s;
  }
  .pill:hover { background: rgba(24, 30, 38, 0.96); transform: translateY(1px); }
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

    let lastCt0 = '';
    const sendMeta = () => {
      const m = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/);
      const ct0 = m ? decodeURIComponent(m[1]) : '';
      if (ct0 && ct0 !== lastCt0) {
        lastCt0 = ct0;
        chrome.runtime.sendMessage({ kind: 'meta', ct0 }).catch(() => {});
      }
    };
    if (isBookmarksPath(window.location.pathname)) sendMeta();
    window.addEventListener('focus', () => { if (isBookmarksPath(window.location.pathname)) sendMeta(); });

    let locale: Locale = detectDefaultLocale();
    const t = () => messages[locale];

    let overlayHost: HTMLDivElement | null = null;
    let cardEl: HTMLDivElement | null = null;
    let pillEl: HTMLButtonElement | null = null;
    let pillDot: HTMLSpanElement | null = null;
    let pillText: HTMLSpanElement | null = null;
    let dot: HTMLSpanElement | null = null;
    let countEl: HTMLDivElement | null = null;
    let statusEl: HTMLSpanElement | null = null;
    let stopBtn: HTMLButtonElement | null = null;
    let closeBtn: HTMLButtonElement | null = null;
    let progressBar: HTMLDivElement | null = null;
    let actionsEl: HTMLDivElement | null = null;
    let primaryBtn: HTMLButtonElement | null = null;
    let secondaryBtn: HTMLButtonElement | null = null;

    let syncActive = false;
    let captured = 0;
    let interceptorReady = false;
    let pendingSync = false;
    let pendingFull = false;
    let minimized = false;

    let overlayPhase: SyncPhase = 'idle';
    let lastPages = 0;
    let lastShownCount = 0;
    let lastAddedCount = 0;
    let lastStoppedEarly = false;
    let lastReasonCode = '';
    let lastReason = '';
    let waitRetryAt = 0;
    let waitTotalSec = 60;
    let waitTimer: number | null = null;

    const clearWaitTimer = () => {
      if (waitTimer !== null) {
        clearInterval(waitTimer);
        waitTimer = null;
      }
    };

    const reportSyncStatus = (phase: SyncPhase, count: number, added: number, pages: number) => {
      chrome.runtime.sendMessage({
        kind: 'sync-status',
        phase,
        captured: count,
        added,
        pages,
      }).catch(() => {});
    };

    const setDotStyle = (bg: string, rgb: string, pulsing: boolean) => {
      for (const el of [dot, pillDot]) {
        if (!el) continue;
        el.style.background = bg;
        el.style.setProperty('--dot-ring', `rgba(${rgb}, 0.25)`);
        el.classList.toggle('pulsing', pulsing);
      }
    };

    const syncVisibility = () => {
      if (!cardEl || !pillEl) return;
      if (minimized && isActiveSyncPhase(overlayPhase)) {
        cardEl.style.display = 'none';
        pillEl.style.display = 'inline-flex';
      } else {
        minimized = false;
        cardEl.style.display = 'block';
        pillEl.style.display = 'none';
      }
    };

    const renderOverlay = () => {
      if (!overlayHost) return;
      const active = isActiveSyncPhase(overlayPhase);

      if (stopBtn) {
        stopBtn.textContent = t().overlayStop;
        stopBtn.style.display = active ? 'inline-block' : 'none';
      }
      if (closeBtn) {
        closeBtn.textContent = active ? '–' : '×';
        closeBtn.title = active ? t().overlayMinimizeTitle : t().overlayHideTitle;
      }
      if (pillEl) {
        pillEl.title = t().overlayExpandTitle;
      }

      const remainingWaitSec = waitRetryAt ? Math.max(1, Math.ceil((waitRetryAt - Date.now()) / 1000)) : waitTotalSec;

      if (overlayPhase === 'connecting') {
        setDotStyle('#38bdf8', '56,189,248', true);
        if (statusEl) statusEl.textContent = t().overlayConnecting;
        if (countEl) countEl.textContent = t().overlayConnectingHint;
        if (progressBar) {
          progressBar.className = 'progress-bar indeterminate';
          progressBar.style.background = '#38bdf8';
          progressBar.style.width = '';
        }
        if (pillText) pillText.textContent = formatMsg(t().overlayMiniSyncing, { n: 0 });
      } else if (overlayPhase === 'start') {
        setDotStyle('#38bdf8', '56,189,248', true);
        if (statusEl) statusEl.textContent = t().overlaySyncing;
        if (countEl) {
          countEl.textContent = lastShownCount > 0
            ? formatMsg(t().overlayFetched, { n: lastShownCount })
            : t().overlayConnectingHint;
        }
        if (progressBar) {
          progressBar.className = 'progress-bar indeterminate';
          progressBar.style.background = '#38bdf8';
          progressBar.style.width = '';
        }
        if (pillText) pillText.textContent = formatMsg(t().overlayMiniSyncing, { n: lastShownCount });
      } else if (overlayPhase === 'progress') {
        setDotStyle('#38bdf8', '56,189,248', true);
        if (statusEl) statusEl.textContent = t().overlaySyncing;
        if (countEl) {
          countEl.textContent = lastAddedCount === lastShownCount && lastAddedCount > 0
            ? formatMsg(t().overlayProgressFirst, { n: lastShownCount, p: lastPages })
            : formatMsg(t().overlayProgress, { added: lastAddedCount, n: lastShownCount, p: lastPages });
        }
        if (progressBar) {
          progressBar.className = 'progress-bar indeterminate';
          progressBar.style.background = '#38bdf8';
          progressBar.style.width = '';
        }
        if (pillText) pillText.textContent = formatMsg(t().overlayMiniSyncing, { n: lastShownCount });
      } else if (overlayPhase === 'waiting') {
        setDotStyle('#f59e0b', '245,158,11', true);
        if (statusEl) {
          statusEl.textContent = lastReasonCode === 'rate-limit'
            ? formatMsg(t().overlayRateLimit, { s: remainingWaitSec })
            : (lastReason || t().overlayWaiting);
        }
        if (countEl) {
          countEl.textContent = formatMsg(t().overlayProgress, { added: lastAddedCount, n: lastShownCount, p: lastPages });
        }
        if (progressBar) {
          progressBar.className = 'progress-bar';
          progressBar.style.background = '#f59e0b';
          const pct = Math.max(4, Math.min(100, Math.round((remainingWaitSec / Math.max(1, waitTotalSec)) * 100)));
          progressBar.style.width = `${pct}%`;
        }
        if (pillText) pillText.textContent = formatMsg(t().overlayMiniWaiting, { s: remainingWaitSec });
      } else if (overlayPhase === 'stopped') {
        setDotStyle('#f59e0b', '245,158,11', false);
        if (statusEl) statusEl.textContent = t().overlayStopped;
        if (countEl) {
          countEl.textContent = lastShownCount > 0
            ? formatMsg(t().overlayPartialSaved, { added: lastAddedCount, n: lastShownCount })
            : formatMsg(t().overlayFetched, { n: 0 });
        }
        if (progressBar) {
          progressBar.className = 'progress-bar';
          progressBar.style.background = '#f59e0b';
          progressBar.style.width = '100%';
        }
      } else if (overlayPhase === 'error') {
        setDotStyle('#f43f5e', '244,63,94', false);
        if (statusEl) {
          statusEl.textContent = lastReasonCode === 'rate-limit' ? t().overlayRateLimitStopped : t().overlayError;
        }
        if (countEl) {
          countEl.textContent = formatMsg(t().overlayPartialSaved, { added: lastAddedCount, n: lastShownCount });
        }
        if (progressBar) {
          progressBar.className = 'progress-bar';
          progressBar.style.background = '#f43f5e';
          progressBar.style.width = '100%';
        }
      } else if (overlayPhase === 'done') {
        const empty = lastShownCount === 0;
        setDotStyle(empty ? '#a1a1aa' : '#10b981', empty ? '161,161,170' : '16,185,129', false);
        if (statusEl) statusEl.textContent = empty ? t().overlayDoneEmpty : t().overlayDone;
        if (countEl) {
          if (empty) {
            countEl.textContent = t().overlayEmptyHint;
          } else if (lastAddedCount === 0) {
            countEl.textContent = formatMsg(t().overlayUpToDate, { n: lastShownCount });
          } else {
            countEl.textContent = formatMsg(t().overlaySyncedSummary, { added: lastAddedCount, n: lastShownCount });
          }
        }
        if (progressBar) {
          progressBar.className = 'progress-bar';
          progressBar.style.background = empty ? '#71717a' : '#10b981';
          progressBar.style.width = '100%';
        }
      }

      if (actionsEl && primaryBtn && secondaryBtn) {
        if (active || overlayPhase === 'idle') {
          actionsEl.style.display = 'none';
        } else {
          actionsEl.style.display = 'flex';
          const canTriage = lastShownCount > 0;
          if (overlayPhase === 'done' && !canTriage) {
            primaryBtn.textContent = t().overlayRetry;
            primaryBtn.dataset.action = 'retry';
            secondaryBtn.style.display = 'none';
          } else if (overlayPhase === 'done') {
            primaryBtn.textContent = t().startTriaging;
            primaryBtn.dataset.action = 'triage';
            if (lastStoppedEarly) {
              secondaryBtn.textContent = t().overlayFullSync;
              secondaryBtn.dataset.action = 'full-sync';
              secondaryBtn.style.display = 'inline-block';
            } else {
              secondaryBtn.style.display = 'none';
            }
          } else {
            // error or stopped
            if (canTriage) {
              primaryBtn.textContent = t().startTriaging;
              primaryBtn.dataset.action = 'triage';
              secondaryBtn.textContent = t().overlayRetry;
              secondaryBtn.dataset.action = 'retry';
              secondaryBtn.style.display = 'inline-block';
            } else {
              primaryBtn.textContent = t().overlayRetry;
              primaryBtn.dataset.action = 'retry';
              secondaryBtn.style.display = 'none';
            }
          }
        }
      }

      syncVisibility();
    };

    chrome.storage.local.get(LOCALE_STORAGE_KEY).then((r) => {
      const saved = normalizeLocale(r[LOCALE_STORAGE_KEY]);
      if (saved) { locale = saved; renderOverlay(); }
    }).catch(() => {});

    chrome.storage.onChanged.addListener((changes, area) => {
      const next = area === 'local' ? normalizeLocale(changes[LOCALE_STORAGE_KEY]?.newValue) : null;
      if (!next) return;
      locale = next;
      renderOverlay();
    });

    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
      const el = document.createElement(tag);
      el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };

    const handleAction = (action: string | undefined) => {
      if (action === 'triage') {
        chrome.runtime.sendMessage({ kind: 'open-triage' }).catch(() => {});
      } else if (action === 'retry') {
        triggerSync(false);
      } else if (action === 'full-sync') {
        triggerSync(true);
      }
    };

    const handleStopClick = () => {
      clearWaitTimer();
      if (interceptorReady && port && syncActive) {
        postToPage({ type: 'stop-sync' });
      } else {
        pendingSync = false;
        syncActive = false;
        overlayPhase = 'stopped';
        reportSyncStatus('stopped', lastShownCount, lastAddedCount, lastPages);
        renderOverlay();
      }
    };

    const ensureOverlay = () => {
      if (overlayHost) {
        overlayHost.style.display = 'block';
        syncVisibility();
        return;
      }
      overlayHost = document.createElement('div');
      overlayHost.id = 'marksweep-overlay-host';
      const shadow = overlayHost.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = OVERLAY_CSS;

      cardEl = mk('div', 'card');
      cardEl.setAttribute('role', 'status');
      cardEl.setAttribute('aria-live', 'polite');
      const header = mk('div', 'header');
      const titleWrap = mk('div', 'title-wrap');
      dot = mk('span', 'dot');
      statusEl = mk('span', 'status', t().overlayConnecting);
      titleWrap.append(dot, statusEl);

      const controls = mk('div', 'controls');
      stopBtn = mk('button', 'stop-btn', t().overlayStop);
      stopBtn.type = 'button';
      stopBtn.onclick = handleStopClick;

      closeBtn = mk('button', 'close', '×');
      closeBtn.type = 'button';
      closeBtn.onclick = () => {
        if (isActiveSyncPhase(overlayPhase)) {
          minimized = true;
          syncVisibility();
        } else {
          clearWaitTimer();
          if (overlayHost) overlayHost.style.display = 'none';
        }
      };
      controls.append(stopBtn, closeBtn);
      header.append(titleWrap, controls);

      countEl = mk('div', 'count', t().overlayConnectingHint);

      const track = mk('div', 'progress-track');
      progressBar = mk('div', 'progress-bar indeterminate');
      track.append(progressBar);

      actionsEl = mk('div', 'actions');
      primaryBtn = mk('button', 'btn-primary', t().startTriaging);
      primaryBtn.type = 'button';
      primaryBtn.onclick = () => handleAction(primaryBtn?.dataset.action);

      secondaryBtn = mk('button', 'btn-secondary');
      secondaryBtn.type = 'button';
      secondaryBtn.onclick = () => handleAction(secondaryBtn?.dataset.action);

      actionsEl.append(primaryBtn, secondaryBtn);
      cardEl.append(header, countEl, track, actionsEl);

      pillEl = mk('button', 'pill');
      pillEl.type = 'button';
      pillDot = mk('span', 'dot pulsing');
      pillText = mk('span', 'pill-text');
      pillEl.append(pillDot, pillText);
      pillEl.onclick = () => {
        minimized = false;
        syncVisibility();
      };

      shadow.append(style, cardEl, pillEl);

      const attach = () => document.body?.appendChild(overlayHost!);
      if (document.body) attach();
      else document.addEventListener('DOMContentLoaded', attach);
    };

    const dispatchStartSync = (full = false) => {
      pendingSync = false;
      pendingFull = false;
      postToPage({ type: 'start-sync', full });
    };

    const handleInterceptorMessage = (data: any) => {
      if (!data || typeof data !== 'object') return;
      const { type, ...rest } = data;
      if (type === 'connected') {
        interceptorReady = true;
        if (pendingSync) dispatchStartSync(pendingFull);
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
            renderOverlay();
          }
        }
      } else if (type === 'scripts') {
        chrome.runtime.sendMessage({ kind: 'scripts', urls: rest.urls }).catch(() => {});
      } else if (type === 'sync-state') {
        const state = String(rest.state || '');
        if (state === 'start' || state === 'done' || state === 'error' || state === 'stopped' || state === 'waiting') {
          ensureOverlay();
        }
        if (state !== 'waiting') clearWaitTimer();

        if (state === 'start') {
          syncActive = true;
          captured = 0;
          overlayPhase = 'start';
          lastShownCount = 0;
          lastAddedCount = 0;
          lastPages = 0;
          lastStoppedEarly = false;
          lastReasonCode = '';
          lastReason = '';
          reportSyncStatus('start', 0, 0, 0);
          renderOverlay();
        } else if (state === 'progress') {
          overlayPhase = 'progress';
          lastShownCount = Number(rest.captured) || 0;
          lastAddedCount = Number(rest.added) || 0;
          lastPages = Number(rest.pages) || 0;
          reportSyncStatus('progress', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
        } else if (state === 'waiting') {
          overlayPhase = 'waiting';
          lastReasonCode = String(rest.reasonCode || '');
          lastReason = String(rest.reason || '');
          if (rest.captured != null) lastShownCount = Number(rest.captured) || lastShownCount;
          if (rest.added != null) lastAddedCount = Number(rest.added) || lastAddedCount;
          if (rest.pages != null) lastPages = Number(rest.pages) || lastPages;
          waitTotalSec = Number(rest.waitSeconds) || 60;
          waitRetryAt = Number(rest.retryAt) || (Date.now() + waitTotalSec * 1000);
          clearWaitTimer();
          waitTimer = window.setInterval(() => {
            if (overlayPhase !== 'waiting') { clearWaitTimer(); return; }
            renderOverlay();
          }, 1000);
          reportSyncStatus('waiting', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
        } else if (state === 'stopped') {
          syncActive = false;
          minimized = false;
          overlayPhase = 'stopped';
          lastShownCount = Number(rest.captured) || captured;
          lastAddedCount = Number(rest.added) || lastAddedCount;
          lastPages = Number(rest.pages) || lastPages;
          reportSyncStatus('stopped', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
        } else if (state === 'error') {
          syncActive = false;
          minimized = false;
          overlayPhase = 'error';
          lastReasonCode = String(rest.reasonCode || '');
          lastShownCount = Number(rest.captured) || captured;
          lastAddedCount = Number(rest.added) || lastAddedCount;
          lastPages = Number(rest.pages) || lastPages;
          reportSyncStatus('error', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
        } else if (state === 'done') {
          syncActive = false;
          minimized = false;
          overlayPhase = 'done';
          lastShownCount = Number(rest.captured) || captured;
          lastAddedCount = Number(rest.added) || lastAddedCount;
          lastPages = Number(rest.pages) || lastPages;
          lastStoppedEarly = Boolean(rest.stoppedEarly);
          reportSyncStatus('done', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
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

    const triggerSync = (full = false) => {
      sendMeta();
      minimized = false;
      overlayPhase = 'connecting';
      lastShownCount = 0;
      lastAddedCount = 0;
      lastPages = 0;
      lastStoppedEarly = false;
      ensureOverlay();
      renderOverlay();
      reportSyncStatus('connecting', 0, 0, 0);

      if (interceptorReady && port) {
        dispatchStartSync(full);
      } else {
        pendingSync = true;
        pendingFull = full;
        if (!port) window.postMessage({ source: 'x-bt-bridge', type: 'ping' }, TARGET_ORIGIN);
      }
    };

    chrome.runtime.onMessage.addListener((m) => { if (m?.kind === 'start-sync') triggerSync(Boolean(m.full)); });
    chrome.runtime.sendMessage({ kind: 'check-sync' }).then((r) => { if (r?.sync) triggerSync(false); }).catch(() => {});
    window.postMessage({ source: 'x-bt-bridge', type: 'ping' }, TARGET_ORIGIN);
  },
});
