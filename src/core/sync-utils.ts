import type { SyncPhase, SyncStatus } from './types';

export const SYNC_STATUS_TTL_MS = 120_000;

const ACTIVE_SYNC_PHASES: ReadonlySet<SyncPhase> = new Set<SyncPhase>([
  'connecting',
  'start',
  'progress',
  'waiting',
]);

export const isActiveSyncPhase = (phase: SyncPhase): boolean => ACTIVE_SYNC_PHASES.has(phase);

export const isLiveSyncStatus = (status: unknown, now = Date.now()): status is SyncStatus => {
  if (!status || typeof status !== 'object') return false;
  const st = status as SyncStatus;
  return isActiveSyncPhase(st.phase) && now - (st.updatedAt || 0) < SYNC_STATUS_TTL_MS;
};

export const isBookmarksPath = (pathname: string): boolean =>
  /^\/i\/(bookmarks|history)(?:\/|$)/.test(pathname);

export const isBookmarksUrl = (raw: unknown): boolean => {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'x.com' && isBookmarksPath(u.pathname);
  } catch {
    return false;
  }
};

export const isAbsTwimgJsUrl = (raw: unknown): raw is string => {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'abs.twimg.com' && u.pathname.endsWith('.js');
  } catch {
    return false;
  }
};

export const prioritizeBundles = (urls: unknown[]): string[] => {
  const score = (u: string) =>
    /\/main\.[^/]+\.js/i.test(u) ? 0 : /bookmark/i.test(u) ? 1 : /client-web/i.test(u) ? 2 : 3;
  return [...new Set(urls.filter(isAbsTwimgJsUrl))].sort((a, b) => score(a) - score(b));
};

export const extractDeleteQueryId = (bundleSource: string): string | null => {
  const m =
    bundleSource.match(/queryId\s*:\s*"([^"]+)"[^}]{0,200}operationName\s*:\s*"DeleteBookmark"/) ||
    bundleSource.match(/operationName\s*:\s*"DeleteBookmark"[^}]*?queryId\s*:\s*"([^"]+)"/);
  return m?.[1] || null;
};
