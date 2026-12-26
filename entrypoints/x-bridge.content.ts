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
    font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  *, *::before, *::after { box-sizing: border-box; }
  @keyframes ms-enter {
    from { opacity: 0; transform: translateY(-8px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes ms-spin {
    to { transform: rotate(360deg); }
  }
  .pill {
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    background: #111111;
    border: 1px solid #3A3A3A;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
    color: #EEEEEE;
    width: max-content;
    min-width: min(320px, calc(100vw - 32px));
    max-width: min(400px, calc(100vw - 32px));
    font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-synthesis: none;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    overflow: hidden;
    animation: ms-enter 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .pill.compact {
    border-radius: 9999px;
    padding: 9px 11px 9px 15px;
  }
  .pill.expanded {
    border-radius: 28px;
    padding: 15px;
    gap: 20px;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 36px;
  }
  .pill.expanded .header {
    align-items: flex-start;
  }
  .icon {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .icon svg {
    width: 24px;
    height: 24px;
    display: block;
  }
  .icon.spinning svg {
    animation: ms-spin 1.1s linear infinite;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }
  .status {
    font-size: 14px;
    line-height: 18px;
    font-weight: 400;
    color: #EEEEEE;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .count {
    font-size: 12px;
    line-height: 16px;
    color: #B4B4B4;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .count .num {
    color: #EEEEEE;
  }
  .stop-btn {
    display: none;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    height: 32px;
    padding: 4px 12px;
    border: 0;
    border-radius: 9999px;
    background: #313131;
    color: #EEEEEE;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    line-height: 18px;
    font-weight: 400;
    white-space: nowrap;
    user-select: none;
    transition: background 0.15s, transform 0.12s;
  }
  .stop-btn:hover { background: #3f3f3f; }
  .stop-btn:active { transform: scale(0.97); }
  .close-btn {
    display: none;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: #606060;
    cursor: pointer;
    user-select: none;
    transition: color 0.15s;
  }
  .close-btn svg {
    width: 24px;
    height: 24px;
    display: block;
  }
  .close-btn:hover {
    color: #EEEEEE;
  }
  .actions {
    display: none;
    align-items: center;
    gap: 16px;
  }
  .btn-primary {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 32px;
    padding: 4px 12px;
    border: 0;
    border-radius: 9999px;
    background: #FFFFFF;
    color: #111111;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    line-height: 20px;
    font-weight: 500;
    letter-spacing: -0.01em;
    white-space: nowrap;
    user-select: none;
    transition: background 0.15s, transform 0.12s;
  }
  .btn-primary:hover { background: #EEEEEE; }
  .btn-primary:active { transform: scale(0.985); }
  .btn-icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    display: none;
  }
  .btn-icon.visible {
    display: inline-flex;
  }
  .btn-icon svg {
    width: 16px;
    height: 16px;
    display: block;
  }
  .btn-secondary {
    display: none;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    height: 32px;
    padding: 4px 12px;
    border: 0;
    border-radius: 9999px;
    background: #313131;
    color: #EEEEEE;
    cursor: pointer;
    font-family: inherit;
    font-size: 14px;
    line-height: 18px;
    font-weight: 400;
    white-space: nowrap;
    user-select: none;
    transition: background 0.15s, transform 0.12s;
  }
  .btn-secondary:hover { background: #3f3f3f; }
  .btn-secondary:active { transform: scale(0.985); }
  @media (prefers-reduced-motion: reduce) {
    .pill, .icon.spinning svg { animation: none; }
  }
`;

type StatusIconName = 'loading' | 'syncing' | 'waiting' | 'done' | 'empty' | 'stopped' | 'error';

const STATUS_ICONS: Record<StatusIconName, string> = {
  loading: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="m17.303 8.818 2.122-2.122a1.5 1.5 0 1 0-2.122-2.12l-2.12 2.12a1.5 1.5 0 1 0 2.12 2.122" fill="#0090FF" opacity="0.12"/><path d="M18 13.5h3a1.5 1.5 0 0 0 0-3h-3a1.5 1.5 0 0 0 0 3" fill="#0090FF" opacity="0.25"/><path d="m15.182 17.303 2.122 2.122a1.5 1.5 0 1 0 2.12-2.122l-2.12-2.12a1.5 1.5 0 1 0-2.122 2.12" fill="#0090FF" opacity="0.45"/><path d="M10.5 18v3a1.5 1.5 0 0 0 3 0v-3a1.5 1.5 0 0 0-3 0" fill="#0090FF" opacity="0.65"/><path d="m6.697 19.424 2.121-2.121a1.5 1.5 0 1 0-2.121-2.122l-2.121 2.122a1.5 1.5 0 0 0 2.12 2.121" fill="#0090FF" opacity="0.8"/><path d="M3 13.5h3a1.5 1.5 0 0 0 0-3H3a1.5 1.5 0 0 0 0 3" fill="#0090FF" opacity="0.95"/><path d="m4.576 6.697 2.121 2.121a1.5 1.5 0 0 0 2.121-2.121l-2.12-2.121a1.5 1.5 0 1 0-2.122 2.12" fill="#0090FF" opacity="0.98"/><path d="M10.5 3v3a1.5 1.5 0 0 0 3 0V3a1.5 1.5 0 0 0-3 0" fill="#0090FF"/></svg>`,
  syncing: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="M5.322 15.416c.409.724.856 1.388 1.457 1.971 2.467 2.395 6.294 2.791 9.204.969a7.5 7.5 0 0 0 1.814-1.593l.369-.489c.296-.426.483-.882.972-1.121 1.049-.512 2.292.371 2.148 1.531-.057.454-.352.855-.598 1.217a10.5 10.5 0 0 1-3.269 3.093c-5.369 3.235-12.376 1.059-14.976-4.642a10.5 10.5 0 0 1-.918-3.586c-.016-.225-.051-.694-.004-.975.119-.711.73-1.251 1.443-1.312.373-.032.711.074 1.026.267l2.678 1.805c.232.17.426.36.556.621.422.848-.055 1.962-.96 2.242-.319.099-.621.065-.942.002m13.355-6.831c-.408-.724-.856-1.388-1.456-1.971-2.467-2.395-6.294-2.791-9.204-.968a7.5 7.5 0 0 0-1.814 1.593l-.37.489c-.295.427-.483.882-.971 1.12-1.049.512-2.292-.372-2.147-1.532.056-.453.352-.854.598-1.216a10.5 10.5 0 0 1 3.269-3.093C11.951-.228 18.957 1.948 21.556 7.65c.515 1.129.828 2.348.918 3.586.017.225.052.694.005.975a1.606 1.606 0 0 1-1.444 1.312c-.373.031-.71-.075-1.025-.268l-2.678-1.804c-.232-.17-.427-.36-.556-.621-.422-.848.055-1.962.96-2.242.319-.099.62-.064.941-.003" fill="#30A46C"/></svg>`,
  waiting: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="m13.803 12 2.97 1.98c1.208.855 2.032 2.122 2.196 3.608.065.579.033 2.359.031 2.412-.03.748-.403 1.426-1.081 1.777-.291.151-.594.21-.919.223H7a2 2 0 0 1-.632-.102C5.535 21.622 5.034 20.856 5 20v-1.859c.048-1.74.806-3.156 2.226-4.161L10.197 12l-2.971-1.98C5.806 9.015 5.048 7.599 5 5.859V4c.034-.856.535-1.622 1.368-1.898.233-.078.387-.092.632-.102h10c.325.013.628.072.919.223C18.597 2.574 18.97 3.252 19 4v1.859c-.048 1.74-.806 3.156-2.227 4.161Z" fill="#FFC53D"/></svg>`,
  done: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="M12.746 2.027a10 10 0 0 1 4.699 1.584c5.563 3.618 6.124 11.579 1.116 15.936a10 10 0 0 1-2.998 1.8 10.1 10.1 0 0 1-4.309.626 10 10 0 0 1-4.699-1.584C.992 16.771.431 8.81 5.439 4.453a10 10 0 0 1 2.998-1.8 10.1 10.1 0 0 1 4.309-.626m-2.16 11.304L8.464 11.21c-.485-.424-1.238-.381-1.577.213-.231.406-.132.864.163 1.201l2.829 2.828c.337.295.795.395 1.201.163l.213-.163 5.656-5.657c.295-.338.395-.795.163-1.201-.339-.593-1.092-.637-1.577-.213Z" fill="#30A46C"/></svg>`,
  empty: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5.75a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5ZM12 11.25a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1Z" fill="#8D8D8D"/></svg>`,
  stopped: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM9.5 8.5A1 1 0 0 1 10.5 9.5v5a1 1 0 1 1-2 0v-5a1 1 0 0 1 1-1Zm5 0a1 1 0 0 1 1 1v5a1 1 0 1 1-2 0v-5a1 1 0 0 1 1-1Z" fill="#FFC53D"/></svg>`,
  error: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="M12.746 2.027a10 10 0 0 1 4.699 1.584c5.563 3.618 6.124 11.579 1.116 15.936a10 10 0 0 1-2.998 1.8 10.1 10.1 0 0 1-4.309.626 10 10 0 0 1-4.699-1.584C.992 16.771.431 8.81 5.439 4.453a10 10 0 0 1 2.998-1.8 10.1 10.1 0 0 1 4.309-.626M12 10.586 9.879 8.465c-.205-.179-.429-.293-.707-.293a1.01 1.01 0 0 0-.967 1.254c.051.197.127.301.26.453L10.586 12l-2.121 2.121c-.133.152-.209.256-.261.453a1.01 1.01 0 0 0 .968 1.254c.278 0 .502-.114.707-.293L12 13.414l2.121 2.121c.152.133.256.209.453.261a1.01 1.01 0 0 0 1.254-.968c0-.278-.114-.502-.293-.707L13.414 12l2.121-2.121c.179-.205.293-.429.293-.707a1.01 1.01 0 0 0-1.254-.968c-.197.052-.301.128-.453.261Z" fill="#E5484D"/></svg>`,
};

const CLOSE_ICON_SVG = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z" fill="none"/><path d="M10.586 12.001 6.343 7.758c-.359-.41-.404-1.01 0-1.414.404-.405 1.005-.359 1.414 0L12 10.587l4.243-4.243c.409-.359 1.01-.404 1.414 0s.359 1.005 0 1.414l-4.243 4.243 4.243 4.242c.359.41.404 1.01 0 1.414-.405.405-1.005.359-1.415 0L12 13.415l-4.243 4.242c-.409.359-1.01.404-1.414 0s-.359-1.005 0-1.414Z" fill="currentColor"/></svg>`;

const BROOM_ICON_SVG = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="ms-broom-clip"><rect width="16" height="16" fill="#fff"/></clipPath></defs><g clip-path="url(#ms-broom-clip)"><path d="M12.522 3.472C12.834 3.059 12.751 2.471 12.338 2.16C11.924 1.848 11.336 1.931 11.025 2.344L9.144 4.84C8.833 5.253 8.915 5.841 9.329 6.153C9.742 6.464 10.33 6.382 10.642 5.968L12.522 3.472Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.813" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.304 6.105L9.106 5.202C8.858 5.015 8.505 5.065 8.318 5.313L7.942 5.812C7.755 6.06 7.805 6.413 8.053 6.6L9.251 7.503C9.499 7.69 9.851 7.64 10.038 7.392L10.415 6.893C10.601 6.645 10.552 6.292 10.304 6.105Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.813" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.553 6.594L6.004 5.995C6.203 5.73 6.5 5.556 6.828 5.51C7.157 5.463 7.49 5.55 7.755 5.749L10.15 7.555C10.415 7.754 10.59 8.051 10.636 8.379C10.682 8.707 10.596 9.04 10.396 9.305L9.945 9.904L5.553 6.594Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.813" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.84 6.732C4.475 7.817 2.873 8.488 1.448 8.822C1.06 8.921 0.866 9.324 1.011 9.714C1.853 11.711 3.924 13.741 6.034 14.783C6.416 14.961 6.849 14.802 7.01 14.422C7.688 12.899 8.742 11.189 9.733 9.666L5.84 6.732Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.813" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.84 6.732C4.475 7.817 2.873 8.488 1.448 8.822C1.06 8.921 0.866 9.324 1.011 9.714C1.853 11.711 3.924 13.741 6.034 14.783C6.416 14.961 6.849 14.802 7.01 14.422C7.688 12.899 8.742 11.189 9.733 9.666L5.84 6.732Z" fill="#FFFFFF" stroke="#111111" stroke-width="0.813" stroke-linejoin="round"/><path d="M5.521 9.544C4.22 10.129 3.069 10.514 2.005 10.886" fill="none" stroke="#111111" stroke-width="0.725" stroke-linecap="round"/><path d="M6.992 11.122C6.09 12.008 5.264 12.793 4.474 13.529" fill="none" stroke="#111111" stroke-width="0.725" stroke-linecap="round"/><path d="M12.522 3.472C12.834 3.059 12.751 2.471 12.338 2.16C11.924 1.848 11.336 1.931 11.025 2.344L9.144 4.84C8.833 5.253 8.915 5.841 9.329 6.153C9.742 6.464 10.33 6.382 10.642 5.968L12.522 3.472Z" fill="#111111"/><path d="M10.304 6.105L9.106 5.202C8.858 5.015 8.505 5.065 8.318 5.313L7.942 5.812C7.755 6.06 7.805 6.413 8.053 6.6L9.251 7.503C9.499 7.69 9.851 7.64 10.038 7.392L10.415 6.893C10.601 6.645 10.552 6.292 10.304 6.105Z" fill="#FFFFFF" stroke="#111111" stroke-width="0.625"/><path d="M5.427 6.656L5.954 5.958C6.154 5.693 6.45 5.518 6.778 5.472C7.107 5.426 7.44 5.512 7.705 5.712L10.2 7.592C10.465 7.792 10.64 8.088 10.686 8.417C10.732 8.745 10.646 9.078 10.446 9.343L9.92 10.042L5.427 6.656Z" fill="#111111"/></g></svg>`;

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
    let pillEl: HTMLDivElement | null = null;
    let iconEl: HTMLDivElement | null = null;
    let lastIconName: StatusIconName | null = null;
    let countEl: HTMLDivElement | null = null;
    let statusEl: HTMLSpanElement | null = null;
    let stopBtn: HTMLButtonElement | null = null;
    let closeBtn: HTMLButtonElement | null = null;
    let actionsEl: HTMLDivElement | null = null;
    let primaryBtn: HTMLButtonElement | null = null;
    let primaryIconEl: HTMLSpanElement | null = null;
    let primaryLabelEl: HTMLSpanElement | null = null;
    let secondaryBtn: HTMLButtonElement | null = null;

    let syncActive = false;
    let interceptorReady = false;
    let pendingSync = false;
    let pendingFull = false;

    let overlayPhase: SyncPhase = 'idle';
    let lastPages = 0;
    let lastShownCount = 0;
    let lastAddedCount = 0;
    let lastStoppedEarly = false;
    let lastReasonCode = '';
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

    const setStatusIcon = (name: StatusIconName, spinning: boolean) => {
      if (!iconEl) return;
      if (lastIconName !== name) {
        lastIconName = name;
        iconEl.innerHTML = STATUS_ICONS[name];
      }
      iconEl.classList.toggle('spinning', spinning);
    };

    const setHighlightedText = (
      el: HTMLElement | null,
      template: string,
      params: Record<string, string | number>,
    ) => {
      if (!el) return;
      el.textContent = '';
      const re = /\{(\w+)\}/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(template))) {
        if (m.index > last) el.append(template.slice(last, m.index));
        const key = m[1];
        if (key in params) {
          const num = document.createElement('span');
          num.className = 'num';
          num.textContent = String(params[key]);
          el.append(num);
        }
        last = re.lastIndex;
      }
      if (last < template.length) el.append(template.slice(last));
    };

    const setPrimaryAction = (label: string, action: string, showBroom: boolean) => {
      if (!primaryBtn || !primaryLabelEl || !primaryIconEl) return;
      primaryBtn.dataset.action = action;
      primaryLabelEl.textContent = label;
      primaryIconEl.classList.toggle('visible', showBroom);
    };

    const setSecondaryAction = (label: string, action: string) => {
      if (!secondaryBtn) return;
      secondaryBtn.textContent = label;
      secondaryBtn.dataset.action = action;
      secondaryBtn.style.display = 'inline-flex';
    };

    const renderOverlay = () => {
      if (!overlayHost || !pillEl) return;
      const active = isActiveSyncPhase(overlayPhase);

      pillEl.className = active ? 'pill compact' : 'pill expanded';

      if (stopBtn) {
        stopBtn.textContent = t().overlayStop;
        stopBtn.style.display = active ? 'inline-flex' : 'none';
      }
      if (closeBtn) {
        closeBtn.title = t().overlayHideTitle;
        closeBtn.setAttribute('aria-label', t().overlayHideTitle);
        closeBtn.style.display = active ? 'none' : 'inline-flex';
      }

      const remainingWaitSec = waitRetryAt ? Math.max(1, Math.ceil((waitRetryAt - Date.now()) / 1000)) : waitTotalSec;

      if (overlayPhase === 'connecting' || overlayPhase === 'start') {
        setStatusIcon('loading', true);
        if (statusEl) statusEl.textContent = t().overlayConnecting;
        if (countEl) countEl.textContent = t().overlayConnectingHint;
      } else if (overlayPhase === 'progress') {
        setStatusIcon('syncing', true);
        if (statusEl) statusEl.textContent = t().overlaySyncing;
        if (lastAddedCount === lastShownCount && lastAddedCount > 0) {
          setHighlightedText(countEl, t().overlayProgressFirst, { n: lastShownCount });
        } else {
          setHighlightedText(countEl, t().overlayProgress, { added: lastAddedCount, n: lastShownCount });
        }
      } else if (overlayPhase === 'waiting') {
        setStatusIcon('waiting', false);
        if (statusEl) statusEl.textContent = t().overlayWaiting;
        if (countEl) countEl.textContent = formatMsg(t().overlayRateLimit, { s: remainingWaitSec });
      } else if (overlayPhase === 'stopped') {
        setStatusIcon('stopped', false);
        if (statusEl) statusEl.textContent = t().overlayStopped;
        if (lastShownCount > 0) {
          setHighlightedText(countEl, t().overlaySyncedSummary, { added: lastAddedCount, n: lastShownCount });
        } else {
          setHighlightedText(countEl, t().overlayFetched, { n: 0 });
        }
      } else if (overlayPhase === 'error') {
        setStatusIcon('error', false);
        if (statusEl) {
          statusEl.textContent = lastReasonCode === 'rate-limit' ? t().overlayRateLimitStopped : t().overlayError;
        }
        if (lastReasonCode === 'no-template' || lastShownCount === 0) {
          if (countEl) countEl.textContent = t().overlayCaptureFailedHint;
        } else {
          setHighlightedText(countEl, t().overlayPartialSaved, { added: lastAddedCount, n: lastShownCount });
        }
      } else if (overlayPhase === 'done') {
        const empty = lastShownCount === 0;
        setStatusIcon(empty ? 'empty' : 'done', false);
        if (statusEl) statusEl.textContent = empty ? t().overlayDoneEmpty : t().overlayDone;
        if (empty) {
          if (countEl) countEl.textContent = t().overlayEmptyHint;
        } else if (lastAddedCount === 0) {
          setHighlightedText(countEl, t().overlayUpToDate, { n: lastShownCount });
        } else {
          setHighlightedText(countEl, t().overlaySyncedSummary, { added: lastAddedCount, n: lastShownCount });
        }
      }

      if (actionsEl && primaryBtn && secondaryBtn) {
        if (active || overlayPhase === 'idle') {
          actionsEl.style.display = 'none';
        } else {
          actionsEl.style.display = 'flex';
          if (lastShownCount === 0) {
            setPrimaryAction(t().overlayRetry, 'retry', false);
            secondaryBtn.style.display = 'none';
          } else {
            setPrimaryAction(t().startTriaging, 'triage', true);
            if (overlayPhase === 'done' && lastStoppedEarly) {
              setSecondaryAction(t().overlayFullSync, 'full-sync');
            } else if (overlayPhase !== 'done') {
              setSecondaryAction(t().overlayRetry, 'retry');
            } else {
              secondaryBtn.style.display = 'none';
            }
          }
        }
      }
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
        return;
      }
      overlayHost = document.createElement('div');
      overlayHost.id = 'marksweep-overlay-host';
      const shadow = overlayHost.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = OVERLAY_CSS;

      pillEl = mk('div', 'pill compact');
      pillEl.setAttribute('role', 'status');
      pillEl.setAttribute('aria-live', 'polite');

      const header = mk('div', 'header');
      iconEl = mk('div', 'icon');
      const textWrap = mk('div', 'text');
      statusEl = mk('span', 'status', t().overlayConnecting);
      countEl = mk('div', 'count', t().overlayConnectingHint);
      textWrap.append(statusEl, countEl);

      stopBtn = mk('button', 'stop-btn', t().overlayStop);
      stopBtn.type = 'button';
      stopBtn.onclick = handleStopClick;

      closeBtn = mk('button', 'close-btn');
      closeBtn.type = 'button';
      closeBtn.innerHTML = CLOSE_ICON_SVG;
      closeBtn.onclick = () => {
        clearWaitTimer();
        if (overlayHost) overlayHost.style.display = 'none';
      };

      header.append(iconEl, textWrap, stopBtn, closeBtn);

      actionsEl = mk('div', 'actions');
      primaryBtn = mk('button', 'btn-primary');
      primaryBtn.type = 'button';
      primaryIconEl = mk('span', 'btn-icon');
      primaryIconEl.innerHTML = BROOM_ICON_SVG;
      primaryLabelEl = mk('span', 'btn-label', t().startTriaging);
      primaryBtn.append(primaryIconEl, primaryLabelEl);
      primaryBtn.onclick = () => handleAction(primaryBtn?.dataset.action);

      secondaryBtn = mk('button', 'btn-secondary');
      secondaryBtn.type = 'button';
      secondaryBtn.onclick = () => handleAction(secondaryBtn?.dataset.action);

      actionsEl.append(primaryBtn, secondaryBtn);
      pillEl.append(header, actionsEl);
      shadow.append(style, pillEl);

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
          overlayPhase = 'start';
          lastShownCount = 0;
          lastAddedCount = 0;
          lastPages = 0;
          lastStoppedEarly = false;
          lastReasonCode = '';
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
          if (rest.captured != null) lastShownCount = Number(rest.captured) || 0;
          if (rest.added != null) lastAddedCount = Number(rest.added) || 0;
          if (rest.pages != null) lastPages = Number(rest.pages) || 0;
          waitTotalSec = Number(rest.waitSeconds) || 60;
          waitRetryAt = Number(rest.retryAt) || (Date.now() + waitTotalSec * 1000);
          clearWaitTimer();
          waitTimer = window.setInterval(() => {
            if (overlayPhase !== 'waiting') { clearWaitTimer(); return; }
            renderOverlay();
          }, 1000);
          reportSyncStatus('waiting', lastShownCount, lastAddedCount, lastPages);
          renderOverlay();
        } else if (state === 'stopped' || state === 'error' || state === 'done') {
          syncActive = false;
          overlayPhase = state;
          if (state === 'error') lastReasonCode = String(rest.reasonCode || '');
          if (state === 'done') lastStoppedEarly = Boolean(rest.stoppedEarly);
          lastShownCount = Number(rest.captured ?? lastShownCount) || 0;
          lastAddedCount = Number(rest.added ?? lastAddedCount) || 0;
          lastPages = Number(rest.pages ?? lastPages) || 0;
          reportSyncStatus(state, lastShownCount, lastAddedCount, lastPages);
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
