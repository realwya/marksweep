import { db } from '../src/db/db';
import type { TweetContent } from '../src/core/types';
import { computeBookmarkOrder } from '../src/core/x-parser';

const QID_TTL_MS = 12 * 3600 * 1000;
const TOMBSTONE_GRACE_MS = 24 * 3600 * 1000;

const isAbsTwimgJsUrl = (raw: unknown): raw is string => {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'abs.twimg.com' && u.pathname.endsWith('.js');
  } catch {
    return false;
  }
};

const prioritizeBundles = (urls: unknown[]): string[] => {
  const score = (u: string) =>
    /\/main\.[^/]+\.js/i.test(u) ? 0 : /bookmark/i.test(u) ? 1 : /client-web/i.test(u) ? 2 : 3;
  return [...new Set(urls.filter(isAbsTwimgJsUrl))].sort((a, b) => score(a) - score(b));
};

const isFromExtensionPage = (sender: chrome.runtime.MessageSender): boolean =>
  sender.id === chrome.runtime.id && Boolean(sender.url?.startsWith(chrome.runtime.getURL('')));

const isFromXContentScript = (sender: chrome.runtime.MessageSender): boolean => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url) return false;
  try {
    const u = new URL(sender.url);
    return u.protocol === 'https:' && u.hostname === 'x.com';
  } catch {
    return false;
  }
};

async function pruneExpiredTombstones(now: number): Promise<void> {
  const cutoff = now - TOMBSTONE_GRACE_MS;
  await db.bookmarks
    .where('[status+updatedAt]')
    .between(['deleted_remote', 0], ['deleted_remote', cutoff])
    .delete();
}

async function discoverDeleteQueryId(urls: unknown[], force = false): Promise<void> {
  if (!force) {
    const s = await chrome.storage.session.get(['deleteQueryId', 'qidAt']);
    if (s.deleteQueryId && Date.now() - ((s.qidAt as number) || 0) < QID_TTL_MS) return;
  }
  for (const url of prioritizeBundles(urls).slice(0, 40)) {
    try {
      const text = await (await fetch(url)).text();
      const m =
        text.match(/queryId\s*:\s*"([^"]+)"[^}]{0,200}operationName\s*:\s*"DeleteBookmark"/) ||
        text.match(/operationName\s*:\s*"DeleteBookmark"[^}]*?queryId\s*:\s*"([^"]+)"/);
      if (m) {
        await chrome.storage.session.set({ deleteQueryId: m[1], qidAt: Date.now() });
        return;
      }
    } catch { /* ignore */ }
  }
}

async function ensureQueryId(force = false): Promise<void> {
  if (force) {
    await chrome.storage.session.remove(['deleteQueryId', 'qidAt']);
  } else {
    const s = await chrome.storage.session.get(['deleteQueryId', 'qidAt']);
    if (s.deleteQueryId && Date.now() - ((s.qidAt as number) || 0) < QID_TTL_MS) return;
  }
  try {
    const html = await (await fetch('https://x.com/', { credentials: 'include' })).text();
    await discoverDeleteQueryId(html.match(/https:\/\/abs\.twimg\.com\/[^"'\\ )]+\.js/g) || [], force);
  } catch { /* ignore */ }
}

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    (async () => {
      switch (msg?.kind) {
        case 'bookmarks-batch': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          const deduped = new Map<string, TweetContent>();
          for (const it of (msg.items || []) as TweetContent[]) {
            if (it?.tweetId) deduped.set(it.tweetId, it);
          }
          let added = 0;
          const now = Date.now();
          if (deduped.size) {
            const ids = [...deduped.keys()];
            await db.transaction('rw', db.bookmarks, async () => {
              const existing = await db.bookmarks.bulkGet(ids);
              await db.bookmarks.bulkPut(ids.map((id, i) => {
                const it = deduped.get(id)!;
                const ex = existing[i];
                if (!ex) {
                  added++;
                  const createdAt = it.createdAt || now;
                  return {
                    ...it,
                    createdAt,
                    bookmarkOrder: computeBookmarkOrder(it.sortIndex, createdAt),
                    status: 'unprocessed' as const,
                    syncedAt: now,
                    updatedAt: now,
                  };
                }
                const sortIndex = it.sortIndex || ex.sortIndex;
                const createdAt = it.createdAt || ex.createdAt;
                const bookmarkOrder = computeBookmarkOrder(sortIndex, createdAt);
                if (ex.status === 'deleted_remote' && now - ex.updatedAt > TOMBSTONE_GRACE_MS) {
                  added++;
                  return {
                    ...ex,
                    ...it,
                    sortIndex,
                    createdAt,
                    bookmarkOrder,
                    status: 'unprocessed' as const,
                    syncedAt: now,
                    updatedAt: now,
                  };
                }
                if (ex.status === 'deleted_remote') {
                  return ex;
                }
                return {
                  ...ex,
                  ...it,
                  sortIndex,
                  createdAt,
                  bookmarkOrder,
                  status: ex.status,
                  syncedAt: ex.syncedAt,
                  updatedAt: ex.updatedAt,
                };
              }));
            });
            await pruneExpiredTombstones(now).catch(() => {});
            await chrome.storage.local.set({ lastSyncAt: now });
          }
          return { added, total: deduped.size };
        }
        case 'meta': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          if (typeof msg.ct0 === 'string' && msg.ct0.length > 0 && msg.ct0.length <= 256) {
            await chrome.storage.session.set({ ct0: msg.ct0 });
          }
          return { ok: true };
        }
        case 'scripts': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          await discoverDeleteQueryId(Array.isArray(msg.urls) ? msg.urls : []);
          return { ok: true };
        }
        case 'ensure-qid': {
          if (!isFromExtensionPage(sender)) return { error: 'unauthorized sender' };
          await ensureQueryId(Boolean(msg.force));
          return { ok: true };
        }
        case 'get-stats': {
          if (!isFromExtensionPage(sender)) return { error: 'unauthorized sender' };
          const [unprocessed, read, trash, { lastSyncAt }] = await Promise.all([
            db.bookmarks.where('status').equals('unprocessed').count(),
            db.bookmarks.where('status').equals('read').count(),
            db.bookmarks.where('status').equals('trash').count(),
            chrome.storage.local.get('lastSyncAt'),
          ]);
          return { unprocessed, read, trash, lastSyncAt: lastSyncAt || 0 };
        }
        case 'start-sync': {
          if (!isFromExtensionPage(sender)) return { error: 'unauthorized sender' };
          const url = 'https://x.com/i/bookmarks';
          const tabs = await chrome.tabs.query({ url: 'https://x.com/*' });
          const bm = tabs.find((t) => t.url && (t.url.includes('/i/bookmarks') || t.url.includes('/i/history')));
          let tabId = bm?.id;
          if (tabId != null) {
            await chrome.storage.session.set({ syncRequestedAt: Date.now(), syncTabId: tabId });
            await chrome.tabs.update(tabId, { url, active: true });
            if (bm!.windowId != null) await chrome.windows.update(bm!.windowId, { focused: true });
          } else {
            const created = await chrome.tabs.create({ url });
            tabId = created.id;
            await chrome.storage.session.set({ syncRequestedAt: Date.now(), syncTabId: tabId ?? null });
          }
          if (tabId != null) {
            const targetTabId = tabId;
            const listener = async (tid: number, info: { status?: string }) => {
              if (tid === targetTabId && info.status === 'complete') {
                chrome.tabs.onUpdated.removeListener(listener);
                const s = await chrome.storage.session.get(['syncRequestedAt', 'syncTabId']);
                const stillPending = Boolean(
                  s.syncRequestedAt &&
                  Date.now() - (s.syncRequestedAt as number) < 90000 &&
                  (s.syncTabId == null || s.syncTabId === targetTabId),
                );
                if (stillPending) {
                  await chrome.storage.session.remove(['syncRequestedAt', 'syncTabId']);
                  chrome.tabs.sendMessage(targetTabId, { kind: 'start-sync' }).catch(() => {});
                }
              }
            };
            chrome.tabs.onUpdated.addListener(listener);
            setTimeout(() => chrome.tabs.onUpdated.removeListener(listener), 30000);
          }
          return { ok: true };
        }
        case 'check-sync': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          const { syncRequestedAt, syncTabId } = await chrome.storage.session.get(['syncRequestedAt', 'syncTabId']);
          const tabMatches = syncTabId == null || sender.tab?.id === syncTabId;
          const fresh = Boolean(tabMatches && syncRequestedAt && Date.now() - (syncRequestedAt as number) < 90000);
          if (fresh) await chrome.storage.session.remove(['syncRequestedAt', 'syncTabId']);
          return { sync: fresh };
        }
        case 'open-triage': {
          if (!isFromExtensionPage(sender) && !isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          const triageUrl = chrome.runtime.getURL('/triage.html');
          const existing = (await chrome.tabs.query({ url: triageUrl }))[0];
          if (existing?.id != null) {
            await chrome.tabs.update(existing.id, { active: true });
            if (existing.windowId != null) await chrome.windows.update(existing.windowId, { focused: true });
          } else {
            await chrome.tabs.create({ url: triageUrl });
          }
          return { ok: true };
        }
        case 'open-x': {
          if (!isFromExtensionPage(sender)) return { error: 'unauthorized sender' };
          await chrome.tabs.create({ url: 'https://x.com/i/bookmarks' });
          return { ok: true };
        }
        case 'clear-all-data': {
          if (!isFromExtensionPage(sender)) return { error: 'unauthorized sender' };
          await db.transaction('rw', db.bookmarks, db.actions, async () => {
            await db.bookmarks.clear();
            await db.actions.clear();
          });
          await Promise.all([
            chrome.storage.local.remove(['lastSyncAt', 'queueProgress']),
            chrome.storage.session.clear(),
          ]);
          return { ok: true };
        }
        default:
          return { error: 'unknown message' };
      }
    })().then(sendResponse, (e) => sendResponse({ error: String(e) }));
    return true;
  });
});
