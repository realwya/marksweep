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

const BOOKMARKS_TEMPLATE_OPERATIONS: ReadonlySet<string> = new Set([
  'Bookmarks',
  'BookmarkTimeline',
  'bookmarkTimelinesAllQuery',
]);

const matchBookmarksGraphqlOperation = (raw: unknown, base = 'https://x.com'): string | null => {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const u = new URL(raw, base);
    if (u.protocol !== 'https:') return null;
    let match: RegExpMatchArray | null = null;
    if (u.hostname === 'x.com') {
      match = u.pathname.match(/^\/i\/api\/graphql\/[^/]+\/([^/]+)\/?$/);
    } else if (u.hostname === 'api.x.com') {
      match = u.pathname.match(/^\/graphql\/[^/]+\/([^/]+)\/?$/);
    }
    return match?.[1] ?? null;
  } catch {
    return null;
  }
};

export const isBookmarksGraphqlUrl = (raw: unknown, base = 'https://x.com'): boolean => {
  const op = matchBookmarksGraphqlOperation(raw, base);
  return Boolean(op && BOOKMARKS_GRAPHQL_OPERATIONS.has(op));
};

export const isBookmarksTemplateUrl = (raw: unknown, base = 'https://x.com'): boolean => {
  const op = matchBookmarksGraphqlOperation(raw, base);
  return Boolean(op && BOOKMARKS_TEMPLATE_OPERATIONS.has(op));
};

export const extractCursorFromUrl = (rawUrl: string, base = 'https://x.com'): string | null => {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl, base);
    const rawVars = u.searchParams.get('variables');
    if (!rawVars) return null;
    const parsed = JSON.parse(rawVars);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const cursor = (parsed as Record<string, unknown>).cursor;
    return typeof cursor === 'string' && cursor ? cursor : null;
  } catch {
    return null;
  }
};

export const hasFatalGraphqlErrors = (
  json: unknown,
  itemsCount: number,
  bottom: string | null,
): boolean => {
  if (!json || typeof json !== 'object') return true;
  return Boolean((json as Record<string, unknown>).errors) && itemsCount === 0 && !bottom;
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
