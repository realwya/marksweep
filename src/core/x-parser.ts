import type { CardPreview, LinkEntity, TweetContent } from './types';

export const unwrapTweet = (r: any): any =>
  r?.__typename === 'TweetWithVisibilityResults' ? r.tweet : r;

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
  tw: any,
  links: { url: string; expanded: string }[],
  tweetUrl: string,
): { card: CardPreview; articleTco: string } | null {
  const art = tw?.article?.article_results?.result || tw?.article_results?.result;
  if (!art || typeof art !== 'object') return null;
  const title = typeof art.title === 'string' ? art.title.trim() : '';
  const cover = art.cover_media?.media_info || art.cover_media_results?.result?.media_info;
  const thumbnail = cover?.original_img_url || cover?.url || '';
  const rawDesc =
    (typeof art.preview_text === 'string' && art.preview_text) ||
    (typeof art.summary_text === 'string' && art.summary_text) ||
    (typeof art.plain_text === 'string' && art.plain_text.slice(0, 240)) || '';
  const description = rawDesc.trim();
  if (!title && !thumbnail && !description) return null;
  const artLink = links.find((l) => /\/i\/article\//i.test(l.expanded));
  const url = artLink?.expanded.replace(/^http:\/\//i, 'https://') ||
    (art.rest_id ? `https://x.com/i/article/${art.rest_id}` : tweetUrl);
  return {
    card: { url, title, description, thumbnail, domain: 'X Article' },
    articleTco: artLink?.url || '',
  };
}

export function extractCard(tw: any): CardPreview | null {
  const bv = (tw?.card?.legacy || tw?.legacy?.card?.legacy || tw?.card)?.binding_values;
  if (!Array.isArray(bv)) return null;
  const byKey = new Map<string, any>(bv.filter((x: any) => x?.key).map((x: any) => [x.key, x.value]));
  const str = (k: string) => byKey.get(k)?.string_value || '';
  const title = str('title');
  const thumbnail = CARD_IMG_KEYS.map((k) => byKey.get(k)?.image_value?.url).find(Boolean) || '';
  if (!title && !thumbnail) return null;
  const url = str('card_url') || str('url');
  let domain = str('vanity_url');
  if (!domain && url) {
    try { domain = new URL(url).host; } catch { /* ignore */ }
  }
  return { url, title, description: str('description'), thumbnail, domain };
}

export function normalizeTweet(r: any, depth = 0, sortIndex?: string): TweetContent | null {
  const tw = unwrapTweet(r);
  const lg = tw?.legacy;
  const id = tw?.rest_id || lg?.id_str;
  if (!id || !lg) return null;

  const rtTw = unwrapTweet(lg.retweeted_status_result?.result);
  const srcTw = rtTw?.legacy ? rtTw : tw;
  const srcLg = srcTw.legacy;

  const u = srcTw.core?.user_results?.result;
  const ul = u?.legacy || {};
  const handle = ul.screen_name || u?.core?.screen_name || 'i';
  const name = ul.name || u?.core?.name || handle;
  const avatar = ul.profile_image_url_https || u?.avatar?.image_url || '';

  const noteRes = srcTw.note_tweet?.note_tweet_results?.result;
  const media = srcLg.extended_entities?.media || srcLg.entities?.media || [];

  const seenLinkUrls = new Set<string>();
  const links: LinkEntity[] = [...(srcLg.entities?.urls || []), ...(noteRes?.entity_set?.urls || [])]
    .filter((e: any) => e?.url && e?.expanded_url && !seenLinkUrls.has(e.url) && (seenLinkUrls.add(e.url), true))
    .map((e: any) => ({ url: e.url, expanded: e.expanded_url, display: e.display_url || e.expanded_url }));

  const outerU = tw.core?.user_results?.result;
  const outerHandle = outerU?.legacy?.screen_name || outerU?.core?.screen_name || handle;
  const tweetUrl = `https://x.com/${outerHandle}/status/${id}`;

  const art = extractArticleCard(srcTw, links, tweetUrl);
  const mediaLinks: string[] = (srcLg.entities?.media || []).map((m: any) => m?.url).filter(Boolean);
  if (art?.articleTco) mediaLinks.push(art.articleTco);

  const qres = depth === 0 && (tw.quoted_status_result?.result || rtTw?.quoted_status_result?.result);
  const quoted = qres ? normalizeTweet(qres, depth + 1) : null;
  if (quoted && srcLg.quoted_status_permalink?.url) mediaLinks.push(srcLg.quoted_status_permalink.url);

  const parsedAt = Date.parse(lg.created_at);
  const out: TweetContent = {
    tweetId: String(id),
    authorName: name,
    authorHandle: handle,
    authorAvatar: avatar,
    text: noteRes?.text || srcLg.full_text || '',
    mediaUrls: media.map((m: any) => m.media_url_https).filter(Boolean),
    tweetUrl,
    createdAt: Number.isFinite(parsedAt) ? parsedAt : 0,
    quoted,
    card: art ? art.card : extractCard(srcTw),
    links,
    mediaLinks,
  };
  if (depth === 0 && sortIndex) out.sortIndex = sortIndex;
  return out;
}

export interface ScannedEntry {
  raw: any;
  sortIndex?: string;
}

export function scanPayload(root: any): { found: Map<string, ScannedEntry>; bottom: string | null } {
  const found = new Map<string, ScannedEntry>();
  let bottom: string | null = null;

  const walk = (node: any, depth: number, inheritedSortIndex?: string) => {
    if (!node || typeof node !== 'object' || depth > 24) return;
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1, inheritedSortIndex);
      return;
    }

    const sortIndex = typeof node.sortIndex === 'string' && node.sortIndex
      ? node.sortIndex
      : inheritedSortIndex;

    const r = node.tweet_results?.result;
    if (r) {
      const tw = unwrapTweet(r);
      const id = tw?.rest_id || tw?.legacy?.id_str;
      if (id) {
        const key = String(id);
        const prev = found.get(key);
        if (!prev || (!prev.sortIndex && sortIndex)) {
          found.set(key, { raw: r, sortIndex });
        }
      }
    }

    if (!bottom && typeof node.entryId === 'string' && node.entryId.startsWith('cursor-bottom')) {
      const v = node.content?.value;
      if (typeof v === 'string' && v) bottom = v;
    }

    for (const k in node) {
      if (Object.prototype.hasOwnProperty.call(node, k)) {
        walk(node[k], depth + 1, sortIndex);
      }
    }
  };

  walk(root, 0);
  return { found, bottom };
}

export function parseBookmarksPayload(root: any): { items: TweetContent[]; bottom: string | null } {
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
  const vars = JSON.parse(u.searchParams.get('variables') || '{}');
  if (cursor) vars.cursor = cursor;
  else delete vars.cursor;
  u.searchParams.set('variables', JSON.stringify(vars));
  return u.toString();
}
