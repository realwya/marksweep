import { db } from '../src/db/db';
import type { SyncPhase, SyncStatus, TweetContent } from '../src/core/types';
import { computeBookmarkOrder } from '../src/core/x-parser';
import {
  extractDeleteMutationInfo,
  isBookmarksUrl,
  isLiveSyncStatus,
  prioritizeBundles,
  type DeleteBookmarkMutationInfo,
} from '../src/core/sync-utils';

const QID_TTL_MS = 12 * 3600 * 1000;
const TOMBSTONE_GRACE_MS = 24 * 3600 * 1000;
const BUNDLE_FETCH_CONCURRENCY = 6;
const MAX_BUNDLE_CANDIDATES = 120;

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

  const candidates = prioritizeBundles(urls).slice(0, MAX_BUNDLE_CANDIDATES);
  if (candidates.length === 0) return;

  const ac = new AbortController();
  let found: DeleteBookmarkMutationInfo | null = null;

  for (let i = 0; i < candidates.length && !found; i += BUNDLE_FETCH_CONCURRENCY) {
    const batch = candidates.slice(i, i + BUNDLE_FETCH_CONCURRENCY);
    await Promise.all(
      batch.map(async (url) => {
        if (found || ac.signal.aborted) return;
        try {
          const res = await fetch(url, { signal: ac.signal });
          if (!res.ok) return;
          const info = extractDeleteMutationInfo(await res.text());
          if (info && !found) {
            found = info;
            ac.abort();
          }
        } catch { /* ignore aborted or failed bundle fetches */ }
      }),
    );
  }

  if (found) {
    const { queryId, operation } = found as DeleteBookmarkMutationInfo;
    await chrome.storage.session.set({
      deleteQueryId: queryId,
      deleteOp: operation,
      qidAt: Date.now(),
    });
  }
}

async function ensureQueryId(force = false): Promise<void> {
  if (force) {
    await chrome.storage.session.remove(['deleteQueryId', 'deleteOp', 'qidAt']);
  } else {
    const s = await chrome.storage.session.get(['deleteQueryId', 'qidAt']);
    if (s.deleteQueryId && Date.now() - ((s.qidAt as number) || 0) < QID_TTL_MS) return;
  }
  try {
    const res = await fetch('https://x.com/', { credentials: 'include' });
    if (!res.ok) return;
    const html = await res.text();
    await discoverDeleteQueryId(html.match(/https:\/\/abs\.twimg\.com\/[^"'\\ )]+\.js/g) || [], force);
  } catch { /* ignore */ }
}

export default defineBackground(() => {
  let pendingSyncCleanup: (() => void) | null = null;

  const watchSyncTabComplete = (targetTabId: number) => {
    pendingSyncCleanup?.();
    const cleanup = () => {
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      if (pendingSyncCleanup === cleanup) pendingSyncCleanup = null;
    };
    const listener = async (tid: number, info: { status?: string }) => {
      if (tid !== targetTabId || info.status !== 'complete') return;
      cleanup();
      const s = await chrome.storage.session.get(['syncRequestedAt', 'syncTabId']);
      const stillPending = Boolean(
        s.syncRequestedAt &&
        Date.now() - (s.syncRequestedAt as number) < 90_000 &&
        (s.syncTabId == null || s.syncTabId === targetTabId),
      );
      if (stillPending) {
        await chrome.storage.session.remove(['syncRequestedAt', 'syncTabId']);
        chrome.tabs.sendMessage(targetTabId, { kind: 'start-sync' }).catch(() => {});
      }
    };
    const timer = setTimeout(cleanup, 30_000);
    chrome.tabs.onUpdated.addListener(listener);
    pendingSyncCleanup = cleanup;
  };

  chrome.tabs.onRemoved.addListener((removedTabId) => {
    chrome.storage.session.get('syncStatus').then(({ syncStatus }) => {
      if (syncStatus && (syncStatus as SyncStatus).tabId === removedTabId) {
        chrome.storage.session.remove('syncStatus').catch(() => {});
      }
    }).catch(() => {});
  });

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
        case 'sync-status': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          const status: SyncStatus = {
            phase: msg.phase as SyncPhase,
            captured: Number(msg.captured) || 0,
            added: Number(msg.added) || 0,
            pages: Number(msg.pages) || 0,
            tabId: sender.tab?.id ?? null,
            updatedAt: Date.now(),
          };
          await chrome.storage.session.set({ syncStatus: status });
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
          const { syncStatus } = await chrome.storage.session.get('syncStatus');
          if (isLiveSyncStatus(syncStatus) && syncStatus.tabId != null) {
            try {
              const activeTab = await chrome.tabs.get(syncStatus.tabId);
              if (activeTab?.id != null) {
                await chrome.tabs.update(activeTab.id, { active: true });
                if (activeTab.windowId != null) await chrome.windows.update(activeTab.windowId, { focused: true });
                return { ok: true, focusedExisting: true };
              }
            } catch { /* tab no longer exists */ }
          }
          const url = 'https://x.com/i/bookmarks';
          const tabs = await chrome.tabs.query({ url: 'https://x.com/*' });
          const bm = tabs.find((t) => isBookmarksUrl(t.url));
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
            watchSyncTabComplete(tabId);
          }
          return { ok: true };
        }
        case 'check-sync': {
          if (!isFromXContentScript(sender)) return { error: 'unauthorized sender' };
          const { syncRequestedAt, syncTabId } = await chrome.storage.session.get(['syncRequestedAt', 'syncTabId']);
          const tabMatches = syncTabId == null || sender.tab?.id === syncTabId;
          const fresh = Boolean(tabMatches && syncRequestedAt && Date.now() - (syncRequestedAt as number) < 90_000);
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
