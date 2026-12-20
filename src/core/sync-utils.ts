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

const BOOKMARKS_GRAPHQL_OPERATIONS: ReadonlySet<string> = new Set([
  'Bookmarks',
  'BookmarkTimeline',
  'BookmarkSearchTimeline',
  'bookmarkTimelinesAllQuery',
]);

const LEGACY_API_HOSTS: ReadonlySet<string> = new Set(['x.com', 'twitter.com']);
const DIRECT_API_HOSTS: ReadonlySet<string> = new Set(['api.x.com', 'api.twitter.com']);

export const isBookmarksGraphqlUrl = (raw: unknown, base = 'https://x.com'): boolean => {
  if (typeof raw !== 'string' || !raw) return false;
  try {
    const u = new URL(raw, base);
    if (u.protocol !== 'https:') return false;
    let match: RegExpMatchArray | null = null;
    if (LEGACY_API_HOSTS.has(u.hostname)) {
      match = u.pathname.match(/^\/i\/api\/graphql\/[^/]+\/([^/]+)\/?$/);
    } else if (DIRECT_API_HOSTS.has(u.hostname)) {
      match = u.pathname.match(/^\/graphql\/[^/]+\/([^/]+)\/?$/);
    }
    return Boolean(match && BOOKMARKS_GRAPHQL_OPERATIONS.has(match[1]));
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
    /\/main\.[^/]+\.js/i.test(u)
      ? 0
      : /bookmark/i.test(u)
        ? 1
        : /\/x-web\/.*\/assets\//i.test(u)
          ? 2
          : /client-web|\/x-web\//i.test(u)
            ? 3
            : 4;
  return [...new Set(urls.filter(isAbsTwimgJsUrl))].sort((a, b) => score(a) - score(b));
};

export type DeleteBookmarkOperation = 'DeleteBookmark' | 'BookmarkDelete';

export interface DeleteBookmarkMutationInfo {
  queryId: string;
  operation: DeleteBookmarkOperation;
}

export const extractDeleteMutationInfo = (bundleSource: string): DeleteBookmarkMutationInfo | null => {
  const legacy =
    bundleSource.match(/queryId\s*:\s*["'`]([^"'`]+)["'`][^}]{0,200}operationName\s*:\s*["'`]DeleteBookmark["'`]/) ||
    bundleSource.match(/operationName\s*:\s*["'`]DeleteBookmark["'`][^}]{0,200}queryId\s*:\s*["'`]([^"'`]+)["'`]/);
  if (legacy?.[1]) {
    return { queryId: legacy[1], operation: 'DeleteBookmark' };
  }

  const relay =
    bundleSource.match(/params\s*:\s*\{(?:\{[^{}]*\}|[^{}]){0,120}?id\s*:\s*["'`]([^"'`]+)["'`](?:\{[^{}]*\}|[^{}]){0,120}?name\s*:\s*["'`]BookmarkDelete["'`]/) ||
    bundleSource.match(/params\s*:\s*\{(?:\{[^{}]*\}|[^{}]){0,120}?name\s*:\s*["'`]BookmarkDelete["'`](?:\{[^{}]*\}|[^{}]){0,120}?id\s*:\s*["'`]([^"'`]+)["'`]/);
  if (relay?.[1]) {
    return { queryId: relay[1], operation: 'BookmarkDelete' };
  }

  return null;
};

export const extractDeleteQueryId = (bundleSource: string): string | null =>
  extractDeleteMutationInfo(bundleSource)?.queryId ?? null;
