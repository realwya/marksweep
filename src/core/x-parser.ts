import type { CardPreview, LinkEntity, TweetContent } from './types';

type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const sliceByCodePoints = (text: string, indices: unknown): string => {
  if (!text || !Array.isArray(indices) || indices.length < 2) return '';
  const start = Number(indices[0]);
  const end = Number(indices[1]);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) return '';
  return Array.from(text).slice(start, end).join('');
};

export const unwrapTweet = (r: unknown): UnknownRecord | null => {
  const rec = asRecord(r);
  if (!rec) return null;
  if (rec.__typename === 'TweetWithVisibilityResults') {
    return asRecord(rec.tweet);
  }
  return rec;
};

const CARD_IMG_KEYS = [
  'thumbnail_image_original', 'thumbnail_image_large', 'thumbnail_image',
  'summary_photo_image_original', 'summary_photo_image_large', 'summary_photo_image',
  'photo_image_full_size_original', 'photo_image_full_size_large', 'player_image_original',
];

export function computeBookmarkOrder(sortIndex?: string, createdAt?: number): string {
  const raw = typeof sortIndex === 'string' ? sortIndex.trim() : '';
  if (/^\d+$/.test(raw)) {
    return raw.padStart(24, '0');
  }
  const ts = typeof createdAt === 'number' && Number.isFinite(createdAt) && createdAt > 0
    ? Math.floor(createdAt)
    : 0;
  // Prefix with '0' so real 19-digit X sortIndex values always sort above timestamp fallbacks
  return String(ts).padStart(24, '0');
}

export function extractArticleCard(
  tw: unknown,
  links: { url: string; expanded: string }[],
  tweetUrl: string,
): { card: CardPreview; articleTco: string } | null {
  const rec = asRecord(tw);
  const articleWrap = asRecord(rec?.article);
  const art =
    asRecord(asRecord(articleWrap?.article_results)?.result) ||
    asRecord(asRecord(rec?.article_results)?.result);
  if (!art) return null;

  const title = asString(art.title).trim();
  const cover =
    asRecord(asRecord(art.cover_media)?.media_info) ||
    asRecord(asRecord(asRecord(art.cover_media_results)?.result)?.media_info);
  const thumbnail = asString(cover?.original_img_url) || asString(cover?.url);
  const rawDesc =
    asString(art.preview_text) ||
    asString(art.summary_text) ||
    asString(art.plain_text).slice(0, 240);
  const description = rawDesc.trim();
  if (!title && !thumbnail && !description) return null;

  const artLink = links.find((l) => /\/i\/article\//i.test(l.expanded));
  const restId = asString(art.rest_id);
  const url =
    artLink?.expanded.replace(/^http:\/\//i, 'https://') ||
    (restId ? `https://x.com/i/article/${restId}` : tweetUrl);

  return {
    card: { url, title, description, thumbnail, domain: 'X Article' },
    articleTco: artLink?.url || '',
  };
}

export function extractCard(tw: unknown): CardPreview | null {
  const rec = asRecord(tw);
  const card = asRecord(rec?.card);
  const legacyCard = asRecord(asRecord(rec?.legacy)?.card);
  const bv =
    asArray(asRecord(card?.legacy)?.binding_values).length > 0
      ? asArray(asRecord(card?.legacy)?.binding_values)
      : asArray(asRecord(legacyCard?.legacy)?.binding_values).length > 0
        ? asArray(asRecord(legacyCard?.legacy)?.binding_values)
        : asArray(card?.binding_values);
  if (bv.length === 0) return null;

  const byKey = new Map<string, UnknownRecord>();
  for (const entry of bv) {
    const item = asRecord(entry);
    const key = asString(item?.key);
    const val = asRecord(item?.value);
    if (key && val) byKey.set(key, val);
  }

  const str = (k: string) => asString(byKey.get(k)?.string_value);
  const title = str('title');
  const thumbnail =
    CARD_IMG_KEYS.map((k) => asString(asRecord(byKey.get(k)?.image_value)?.url)).find(Boolean) || '';
  if (!title && !thumbnail) return null;

  const url = str('card_url') || str('url');
  let domain = str('vanity_url') || str('domain');
  if (!domain && url) {
    try { domain = new URL(url).host; } catch { /* ignore */ }
  }
  return { url, title, description: str('description'), thumbnail, domain };
}

export function normalizeTweet(r: unknown, depth = 0, sortIndex?: string): TweetContent | null {
  const tw = unwrapTweet(r);
  const lg = asRecord(tw?.legacy);
  const details = asRecord(tw?.details);
  const id = asString(tw?.rest_id) || asString(lg?.id_str);
  if (!tw || !id || (!lg && !details)) return null;

  const rtTw = unwrapTweet(
    asRecord(lg?.retweeted_status_result)?.result ??
      asRecord(lg?.retweeted_status_results)?.result ??
      asRecord(tw.retweeted_status_results)?.result ??
      asRecord(tw.retweeted_status_result)?.result,
  );
  const rtLg = asRecord(rtTw?.legacy);
  const rtDetails = asRecord(rtTw?.details);
  const hasRt = Boolean(rtTw && (rtLg || rtDetails));
  const srcTw = hasRt ? rtTw! : tw;
  const srcLg = hasRt ? rtLg : lg;
  const srcDetails = hasRt ? rtDetails : details;

  const rawU = asRecord(asRecord(asRecord(srcTw.core)?.user_results)?.result);
  const u = asRecord(rawU?.user) || rawU;
  const ul = asRecord(u?.legacy);
  const uCore = asRecord(u?.core);
  const handle = asString(ul?.screen_name) || asString(uCore?.screen_name) || 'i';
  const name = asString(ul?.name) || asString(uCore?.name) || handle;
  const avatar = asString(ul?.profile_image_url_https) || asString(asRecord(u?.avatar)?.image_url);

  const noteRes = asRecord(asRecord(asRecord(srcTw.note_tweet)?.note_tweet_results)?.result);
  const srcEntities = asRecord(srcLg?.entities);
  const mediaEntities2 = asArray(srcTw.media_entities2);
  const extMedia = asArray(asRecord(srcLg?.extended_entities)?.media);
  const entMedia = asArray(srcEntities?.media);
  const media = mediaEntities2.length > 0
    ? mediaEntities2
    : extMedia.length > 0
      ? extMedia
      : entMedia;

  const seenLinkUrls = new Set<string>();
  const rawUrls = [
    ...asArray(srcTw.url_entities),
    ...asArray(srcEntities?.urls),
    ...asArray(asRecord(noteRes?.entity_set)?.urls),
  ];
  const links: LinkEntity[] = [];
  for (const raw of rawUrls) {
    const e = asRecord(raw);
    const url = asString(e?.url);
    const expanded = asString(e?.expanded_url);
    if (!url || !expanded || seenLinkUrls.has(url)) continue;
    seenLinkUrls.add(url);
    links.push({ url, expanded, display: asString(e?.display_url) || expanded });
  }

  const rawOuterU = asRecord(asRecord(asRecord(tw.core)?.user_results)?.result);
  const outerU = asRecord(rawOuterU?.user) || rawOuterU;
  const outerHandle =
    asString(asRecord(outerU?.legacy)?.screen_name) ||
    asString(asRecord(outerU?.core)?.screen_name) ||
    handle;
  const tweetUrl = `https://x.com/${outerHandle}/status/${id}`;

  const rawFullText = asString(srcDetails?.full_text) || asString(srcLg?.full_text);
  const text = asString(noteRes?.text) || rawFullText;

  const art = extractArticleCard(srcTw, links, tweetUrl);
  const mediaLinkSet = new Set<string>();
  for (const m of [...mediaEntities2, ...entMedia]) {
    const rec = asRecord(m);
    const url = asString(rec?.url);
    if (url) {
      mediaLinkSet.add(url);
    } else if (rawFullText) {
      const sliced = sliceByCodePoints(rawFullText, rec?.indices);
      if (/^https?:\/\/t\.co\/\S+$/i.test(sliced)) mediaLinkSet.add(sliced);
    }
  }
  if (art?.articleTco) mediaLinkSet.add(art.articleTco);
  else if (art && /^https?:\/\/t\.co\/\S+$/i.test(text.trim())) mediaLinkSet.add(text.trim());

  const qres =
    depth === 0
      ? asRecord(tw.quoted_status_result)?.result ??
        asRecord(tw.quoted_tweet_results)?.result ??
        asRecord(rtTw?.quoted_status_result)?.result ??
        asRecord(rtTw?.quoted_tweet_results)?.result
      : undefined;
  const quoted = qres ? normalizeTweet(qres, depth + 1) : null;
  const quotedPermalink = asString(asRecord(srcLg?.quoted_status_permalink)?.url);
  if (quoted && quotedPermalink) mediaLinkSet.add(quotedPermalink);

  const detailsMs = Number(details?.created_at_ms);
  const parsedAt = Number.isFinite(detailsMs) && detailsMs > 0
    ? detailsMs
    : Date.parse(asString(lg?.created_at));
  const out: TweetContent = {
    tweetId: id,
    authorName: name,
    authorHandle: handle,
    authorAvatar: avatar,
    text,
    mediaUrls: media
      .map((m) => asString(asRecord(m)?.media_url_https))
      .filter(Boolean),
    tweetUrl,
    createdAt: Number.isFinite(parsedAt) ? parsedAt : 0,
    quoted,
    card: art ? art.card : extractCard(srcTw),
    links,
    mediaLinks: [...mediaLinkSet],
  };
  if (depth === 0 && sortIndex) out.sortIndex = sortIndex;
  return out;
}

export interface ScannedEntry {
  raw: unknown;
  sortIndex?: string;
}

export function scanPayload(root: unknown): { found: Map<string, ScannedEntry>; bottom: string | null } {
  const found = new Map<string, ScannedEntry>();
  let bottom: string | null = null;

  const walk = (node: unknown, depth: number, inheritedSortIndex?: string) => {
    if (!node || typeof node !== 'object' || depth > 24) return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1, inheritedSortIndex);
      return;
    }

    const rec = node as UnknownRecord;
    const ownSortIndex =
      (typeof rec.sortIndex === 'string' && rec.sortIndex) ||
      (typeof rec.sort_index === 'string' && rec.sort_index) ||
      '';
    const sortIndex = ownSortIndex || inheritedSortIndex;

    const r = asRecord(rec.tweet_results)?.result;
    if (r) {
      const tw = unwrapTweet(r);
      const id = asString(tw?.rest_id) || asString(asRecord(tw?.legacy)?.id_str);
      if (id) {
        const prev = found.get(id);
        if (!prev || (!prev.sortIndex && sortIndex)) {
          found.set(id, { raw: r, sortIndex });
        }
      }
    }

    if (!bottom) {
      const entryId =
        (typeof rec.entryId === 'string' && rec.entryId) ||
        (typeof rec.entry_id === 'string' && rec.entry_id) ||
        '';
      const content = asRecord(rec.content);
      const cursorType = asString(content?.cursor_type) || asString(content?.cursorType);
      if (entryId.startsWith('cursor-bottom') || cursorType.toLowerCase() === 'bottom') {
        const v = content?.value;
        if (typeof v === 'string' && v) bottom = v;
      }
    }

    for (const k in rec) {
      if (Object.prototype.hasOwnProperty.call(rec, k)) {
        walk(rec[k], depth + 1, sortIndex);
      }
    }
  };

  walk(root, 0);
  return { found, bottom };
}

export function parseBookmarksPayload(root: unknown): { items: TweetContent[]; bottom: string | null } {
  const { found, bottom } = scanPayload(root);
  const items: TweetContent[] = [];
  for (const entry of found.values()) {
    const normalized = normalizeTweet(entry.raw, 0, entry.sortIndex);
    if (normalized) items.push(normalized);
  }
  return { items, bottom };
}

export function buildPageUrl(url: string, cursor: string | null): string {
  const u = new URL(url);
  let vars: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(u.searchParams.get('variables') || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      vars = parsed as Record<string, unknown>;
    }
  } catch {
    vars = {};
  }
  if (cursor) vars.cursor = cursor;
  else delete vars.cursor;
  u.searchParams.set('variables', JSON.stringify(vars));
  return u.toString();
}
