import { messages, type Locale } from '../i18n/messages';
import type { DeleteBookmarkOperation } from './sync-utils';

const WEB_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

export interface Credentials {
  ct0?: string;
  deleteQueryId?: string;
  deleteOp?: DeleteBookmarkOperation;
}

export type QueueErrorCode = 'rate-limited' | 'auth' | 'stale-qid' | 'http' | 'graphql';

export class QueueError extends Error {
  override readonly name = 'QueueError';
  readonly code: QueueErrorCode;
  constructor(code: QueueErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const getCredentials = async (): Promise<Credentials> =>
  (await chrome.storage.session.get(['ct0', 'deleteQueryId', 'deleteOp'])) as Credentials;

const IGNORABLE_DELETE_ERROR_CODES = new Set([34, 63, 144, 179]);

export const isAlreadyGoneError = (err: { code?: number; message?: string } | undefined): boolean => {
  if (!err) return false;
  if (typeof err.code === 'number' && IGNORABLE_DELETE_ERROR_CODES.has(err.code)) return true;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('not found') || msg.includes('does not exist') || msg.includes('no status found');
};

export async function unbookmarkOne(
  tweetId: string,
  cred: Credentials,
  signal?: AbortSignal,
): Promise<{ rateLimitRemaining?: number; alreadyGone?: boolean }> {
  const isRelay = cred.deleteOp === 'BookmarkDelete';
  const endpoint = isRelay
    ? `https://api.x.com/graphql/${cred.deleteQueryId}/BookmarkDelete`
    : `https://x.com/i/api/graphql/${cred.deleteQueryId}/DeleteBookmark`;
  const variables = isRelay ? { tweetId } : { tweet_id: tweetId };
  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${WEB_BEARER}`,
      'x-csrf-token': cred.ct0 || '',
      'x-twitter-auth-type': 'OAuth2Session',
      'x-twitter-active-user': 'yes',
    },
    body: JSON.stringify({ variables, queryId: cred.deleteQueryId }),
  });
  if (res.status === 429) throw new QueueError('rate-limited', '429 Too Many Requests');
  if (res.status === 401 || res.status === 403) throw new QueueError('auth', String(res.status));
  if (res.status === 404) throw new QueueError('stale-qid', 'HTTP 404');
  if (!res.ok) throw new QueueError('http', `HTTP ${res.status}`);
  const rawRem = res.headers.get('x-rate-limit-remaining');
  const rem = rawRem !== null && rawRem !== '' ? Number(rawRem) : NaN;
  const json = await res.json().catch(() => null);
  if (!json || typeof json !== 'object') {
    throw new QueueError('auth', 'Unexpected non-JSON response');
  }
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    if (json.errors.every((e: { code?: number; message?: string }) => isAlreadyGoneError(e))) {
      return Number.isFinite(rem) ? { rateLimitRemaining: rem, alreadyGone: true } : { alreadyGone: true };
    }
    throw new QueueError('graphql', JSON.stringify(json.errors[0]));
  }
  if (!('data' in json)) {
    throw new QueueError('graphql', 'Missing data field');
  }
  return Number.isFinite(rem) ? { rateLimitRemaining: rem } : {};
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export const jitter = (rem?: number) =>
  rem !== undefined && rem <= 10 ? 1500 + Math.random() * 1500 : 400 + Math.random() * 500;

export const COOLDOWN_EVERY = 40;
export const cooldownSeconds = () => 5 + Math.floor(Math.random() * 4);

export const queueErrorMessage = (code: QueueErrorCode, locale: Locale = 'zh'): string => {
  const m = messages[locale];
  return code === 'rate-limited' ? m.errRateLimited : code === 'auth' ? m.errAuth : m.errDefault;
};
