import Dexie, { type Table } from 'dexie';
import type { BookmarkItem, ActionRecord } from '../core/types';
import { computeBookmarkOrder } from '../core/x-parser';

export class XbtDB extends Dexie {
  bookmarks!: Table<BookmarkItem, string>;
  actions!: Table<ActionRecord, number>;

  constructor() {
    super('x-bookmark-tinder');
    this.version(1).stores({
      bookmarks: 'tweetId,status,updatedAt,syncedAt,createdAt',
      actions: '++id,tweetId,createdAt',
    });
    this.version(2).stores({
      bookmarks: 'tweetId,status,updatedAt,syncedAt,createdAt,[status+createdAt],[status+updatedAt]',
      actions: '++id,tweetId,createdAt',
    });
    this.version(3).stores({
      bookmarks: 'tweetId,status,updatedAt,syncedAt,createdAt,[status+createdAt],[status+updatedAt],[status+bookmarkOrder]',
      actions: '++id,tweetId,createdAt',
    }).upgrade(async (tx) => {
      await tx.table('bookmarks').toCollection().modify((item: Partial<BookmarkItem>) => {
        if (!item.bookmarkOrder) {
          item.bookmarkOrder = computeBookmarkOrder(item.sortIndex, item.createdAt);
        }
      });
    });
  }
}

export const db = new XbtDB();
