import type { BookmarkItem } from './types';

export type DeckOrderable = Pick<BookmarkItem, 'tweetId' | 'bookmarkOrder' | 'skippedAt'>;

export const compareDeckItems = (a: DeckOrderable, b: DeckOrderable): number => {
  const aSkipped = Boolean(a.skippedAt);
  const bSkipped = Boolean(b.skippedAt);
  if (aSkipped !== bSkipped) return aSkipped ? 1 : -1;
  if (aSkipped && bSkipped) {
    const diff = (a.skippedAt || 0) - (b.skippedAt || 0);
    if (diff !== 0) return diff;
  }
  if (a.bookmarkOrder > b.bookmarkOrder) return -1;
  if (a.bookmarkOrder < b.bookmarkOrder) return 1;
  return 0;
};

export const orderDeckRows = <T extends DeckOrderable>(rows: T[]): T[] =>
  [...rows].sort(compareDeckItems);

export const mergeIncomingDeckItems = <T extends DeckOrderable>(
  prev: T[],
  pos: number,
  incomingRows: T[],
  added: T[],
): T[] => {
  const safePos = Math.max(0, pos);
  const insertAt = safePos < prev.length ? safePos + 1 : prev.length;
  const head = prev.slice(0, insertAt);
  const seen = new Set(head.map((r) => r.tweetId));
  const rowById = new Map(incomingRows.map((r) => [r.tweetId, r]));

  const tail: T[] = [];
  for (const r of prev.slice(insertAt)) {
    if (seen.has(r.tweetId)) continue;
    seen.add(r.tweetId);
    tail.push(rowById.get(r.tweetId) ?? r);
  }
  for (const r of added) {
    if (seen.has(r.tweetId)) continue;
    seen.add(r.tweetId);
    tail.push(rowById.get(r.tweetId) ?? r);
  }
  tail.sort(compareDeckItems);
  return [...head, ...tail];
};
