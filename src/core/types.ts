export type BookmarkStatus = 'unprocessed' | 'read' | 'trash' | 'deleted_remote';

export interface CardPreview {
  url: string;
  title: string;
  description: string;
  thumbnail: string;
  domain: string;
}

export interface LinkEntity {
  url: string;
  expanded: string;
  display: string;
}

export interface TweetContent {
  tweetId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  text: string;
  mediaUrls: string[];
  tweetUrl: string;
  createdAt: number;
  sortIndex?: string;
  quoted?: TweetContent | null;
  card?: CardPreview | null;
  links?: LinkEntity[];
  mediaLinks?: string[];
}

export interface BookmarkItem extends TweetContent {
  bookmarkOrder: string;
  syncedAt: number;
  status: BookmarkStatus;
  updatedAt: number;
  skippedAt?: number;
}

export interface ActionRecord {
  id?: number;
  tweetId: string;
  action: 'skip' | 'read' | 'trash';
  prevStatus: BookmarkStatus;
  createdAt: number;
}

export type SyncPhase = 'idle' | 'connecting' | 'start' | 'progress' | 'waiting' | 'stopped' | 'error' | 'done';

export interface SyncStatus {
  phase: SyncPhase;
  captured: number;
  added: number;
  pages: number;
  tabId: number | null;
  updatedAt: number;
}
