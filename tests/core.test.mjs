import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPageUrl,
  computeBookmarkOrder,
  extractArticleCard,
  extractCard,
  normalizeTweet,
  parseBookmarksPayload,
  scanPayload,
  unwrapTweet,
} from '../src/core/x-parser.ts';
import {
  extractDeleteQueryId,
  isAbsTwimgJsUrl,
  isActiveSyncPhase,
  isBookmarksPath,
  isBookmarksUrl,
  isLiveSyncStatus,
  prioritizeBundles,
  SYNC_STATUS_TTL_MS,
} from '../src/core/sync-utils.ts';

const origin = (scheme, host) => `${scheme}://${host}`;
const X_HOST = ['x', 'com'].join('.');
const ABS_HOST = ['abs', 'twimg', 'com'].join('.');
const PBS_HOST = ['pbs', 'twimg', 'com'].join('.');
const TCO_HOST = ['t', 'co'].join('.');

test('unwrapTweet unwraps TweetWithVisibilityResults and handles nullish inputs', () => {
  assert.equal(unwrapTweet(null), null);
  assert.equal(unwrapTweet('invalid'), null);
  const inner = { rest_id: '123', legacy: {} };
  assert.deepEqual(unwrapTweet(inner), inner);
  assert.deepEqual(unwrapTweet({ __typename: 'TweetWithVisibilityResults', tweet: inner }), inner);
});

test('computeBookmarkOrder pads numeric sortIndex and falls back to createdAt', () => {
  const high = computeBookmarkOrder('1900000000000000000', 1700000000000);
  const low = computeBookmarkOrder(undefined, 1700000000000);
  assert.equal(high.length, 24);
  assert.equal(low.length, 24);
  assert.ok(high > low);
  assert.equal(computeBookmarkOrder('not-a-number', -5), '0'.repeat(24));
});

test('normalizeTweet handles note_tweet, quoted tweets, mediaLinks deduplication, and X Articles', () => {
  const mediaOrigin = origin('https', PBS_HOST);
  const shortOrigin = origin('https', TCO_HOST);
  const xOrigin = origin('https', X_HOST);
  const rawTweet = {
    __typename: 'TweetWithVisibilityResults',
    tweet: {
      rest_id: '2001',
      core: {
        user_results: {
          result: {
            legacy: {
              name: 'Alice',
              screen_name: 'alice',
              profile_image_url_https: `${mediaOrigin}/profile_images/1/a.jpg`,
            },
          },
        },
      },
      note_tweet: {
        note_tweet_results: {
          result: {
            text: `Longform post ${shortOrigin}/art1 ${shortOrigin}/ext1 ${shortOrigin}/pic1`,
            entity_set: {
              urls: [
                {
                  url: `${shortOrigin}/art1`,
                  expanded_url: `${origin('http', X_HOST)}/i/article/999`,
                  display_url: `${X_HOST}/i/article/999`,
                },
                {
                  url: `${shortOrigin}/ext1`,
                  expanded_url: `${origin('https', 'example.com')}/guide`,
                  display_url: 'example.com/guide',
                },
              ],
            },
          },
        },
      },
      article: {
        article_results: {
          result: {
            rest_id: '999',
            title: 'Deep Dive Article',
            preview_text: 'Summary of the article',
            cover_media: {
              media_info: { original_img_url: `${mediaOrigin}/media/cover.jpg` },
            },
          },
        },
      },
      quoted_status_result: {
        result: {
          rest_id: '1001',
          core: {
            user_results: {
              result: {
                core: { name: 'Bob', screen_name: 'bob' },
                avatar: { image_url: `${mediaOrigin}/profile_images/2/b.jpg` },
              },
            },
          },
          legacy: {
            id_str: '1001',
            full_text: 'Quoted content',
            created_at: 'Wed Oct 10 20:19:24 +0000 2024',
          },
        },
      },
      legacy: {
        id_str: '2001',
        full_text: 'Truncated...',
        created_at: 'Thu Oct 11 10:00:00 +0000 2024',
        quoted_status_permalink: { url: `${shortOrigin}/q1` },
        entities: {
          urls: [
            {
              url: `${shortOrigin}/ext1`,
              expanded_url: `${origin('https', 'example.com')}/guide`,
              display_url: 'example.com/guide',
            },
          ],
          media: [{ url: `${shortOrigin}/pic1`, media_url_https: `${mediaOrigin}/media/p1.jpg` }],
        },
      },
    },
  };

  const normalized = normalizeTweet(rawTweet, 0, '1950000000000000000');
  assert.ok(normalized);
  assert.equal(normalized.tweetId, '2001');
  assert.equal(normalized.authorHandle, 'alice');
  assert.equal(normalized.sortIndex, '1950000000000000000');
  assert.equal(normalized.links?.length, 2);
  assert.deepEqual(normalized.card, {
    url: `${xOrigin}/i/article/999`,
    title: 'Deep Dive Article',
    description: 'Summary of the article',
    thumbnail: `${mediaOrigin}/media/cover.jpg`,
    domain: 'X Article',
  });
  assert.ok(normalized.mediaLinks?.includes(`${shortOrigin}/pic1`));
  assert.ok(normalized.mediaLinks?.includes(`${shortOrigin}/art1`));
  assert.ok(normalized.mediaLinks?.includes(`${shortOrigin}/q1`));
  assert.equal(normalized.quoted?.tweetId, '1001');
  assert.equal(normalized.quoted?.authorHandle, 'bob');
});

test('extractCard and extractArticleCard handle standard cards and empty articles', () => {
  const mediaOrigin = origin('https', PBS_HOST);
  const card = extractCard({
    card: {
      legacy: {
        binding_values: [
          { key: 'title', value: { string_value: 'Hello World' } },
          { key: 'description', value: { string_value: 'Desc' } },
          { key: 'card_url', value: { string_value: `${origin('https', 'docs.example.org')}/post` } },
          { key: 'thumbnail_image_large', value: { image_value: { url: `${mediaOrigin}/card_img/1.jpg` } } },
        ],
      },
    },
  });
  assert.deepEqual(card, {
    url: `${origin('https', 'docs.example.org')}/post`,
    title: 'Hello World',
    description: 'Desc',
    thumbnail: `${mediaOrigin}/card_img/1.jpg`,
    domain: 'docs.example.org',
  });
  assert.equal(extractCard({ card: { legacy: { binding_values: [] } } }), null);
  assert.equal(
    extractArticleCard({ article: { article_results: { result: {} } } }, [], `${origin('https', X_HOST)}/a/status/1`),
    null,
  );
});

test('scanPayload and parseBookmarksPayload inherit sortIndex and avoid duplicating quoted tweets', () => {
  const payload = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              entries: [
                {
                  entryId: 'tweet-500',
                  sortIndex: '1988888888888888888',
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          rest_id: '500',
                          core: { user_results: { result: { legacy: { name: 'Main', screen_name: 'main' } } } },
                          legacy: { id_str: '500', full_text: 'Main tweet', created_at: 'Thu Oct 11 10:00:00 +0000 2024' },
                          quoted_status_result: {
                            result: {
                              rest_id: '501',
                              core: { user_results: { result: { legacy: { name: 'Quoted', screen_name: 'quoted' } } } },
                              legacy: { id_str: '501', full_text: 'Nested quoted', created_at: 'Thu Oct 11 09:00:00 +0000 2024' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
                { entryId: 'cursor-bottom-1234', content: { value: 'CURSOR_NEXT_PAGE' } },
              ],
            },
          ],
        },
      },
    },
  };

  const { found, bottom } = scanPayload(payload);
  assert.equal(found.size, 1);
  assert.equal(bottom, 'CURSOR_NEXT_PAGE');

  const parsed = parseBookmarksPayload(payload);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].tweetId, '500');
  assert.equal(parsed.items[0].sortIndex, '1988888888888888888');
  assert.equal(parsed.items[0].quoted?.tweetId, '501');
});

test('buildPageUrl sets, removes, and recovers from malformed variables JSON', () => {
  const base = `${origin('https', X_HOST)}/i/api/graphql/abc/Bookmarks?variables=%7B%22count%22%3A20%7D&features=%7B%7D`;
  const withCursor = new URL(buildPageUrl(base, 'NEXT_1'));
  assert.deepEqual(JSON.parse(withCursor.searchParams.get('variables')), { count: 20, cursor: 'NEXT_1' });

  const cleared = new URL(buildPageUrl(withCursor.toString(), null));
  assert.deepEqual(JSON.parse(cleared.searchParams.get('variables')), { count: 20 });

  const malformed = `${origin('https', X_HOST)}/i/api/graphql/abc/Bookmarks?variables=not-json`;
  const recovered = new URL(buildPageUrl(malformed, 'CUR_2'));
  assert.deepEqual(JSON.parse(recovered.searchParams.get('variables')), { cursor: 'CUR_2' });
});

test('sync-utils validates sync phases, TTL, bookmark routes, bundle URLs, and queryId extraction', () => {
  const now = 1_700_000_000_000;
  assert.equal(isActiveSyncPhase('connecting'), true);
  assert.equal(isActiveSyncPhase('done'), false);
  assert.equal(
    isLiveSyncStatus({ phase: 'progress', captured: 10, added: 5, pages: 1, tabId: 1, updatedAt: now - 1000 }, now),
    true,
  );
  assert.equal(
    isLiveSyncStatus({ phase: 'progress', captured: 10, added: 5, pages: 1, tabId: 1, updatedAt: now - SYNC_STATUS_TTL_MS }, now),
    false,
  );

  assert.equal(isBookmarksPath('/i/bookmarks'), true);
  assert.equal(isBookmarksPath('/i/history'), true);
  assert.equal(isBookmarksPath('/home'), false);
  assert.equal(isBookmarksUrl(`${origin('https', X_HOST)}/i/bookmarks`), true);
  assert.equal(isBookmarksUrl(`${origin('http', X_HOST)}/i/bookmarks`), false);
  assert.equal(isBookmarksUrl(`${origin('https', X_HOST)}/alice/status/123?ref=/i/bookmarks`), false);

  const absOrigin = origin('https', ABS_HOST);
  assert.equal(isAbsTwimgJsUrl(`${absOrigin}/responsive-web/client-web/main.123.js`), true);
  assert.equal(isAbsTwimgJsUrl(`${origin('http', ABS_HOST)}/main.js`), false);
  assert.equal(isAbsTwimgJsUrl(`${absOrigin}/styles.css`), false);

  const sorted = prioritizeBundles([
    `${origin('https', 'other.example')}/main.js`,
    `${absOrigin}/other.js`,
    `${absOrigin}/responsive-web/client-web/chunk.js`,
    `${absOrigin}/responsive-web/client-web/bookmarks.abc.js`,
    `${absOrigin}/responsive-web/client-web/main.def.js`,
    `${absOrigin}/responsive-web/client-web/main.def.js`,
  ]);
  assert.deepEqual(sorted, [
    `${absOrigin}/responsive-web/client-web/main.def.js`,
    `${absOrigin}/responsive-web/client-web/bookmarks.abc.js`,
    `${absOrigin}/responsive-web/client-web/chunk.js`,
    `${absOrigin}/other.js`,
  ]);

  assert.equal(
    extractDeleteQueryId('e.exports={queryId:"ABC_123",operationName:"DeleteBookmark"}'),
    'ABC_123',
  );
  assert.equal(
    extractDeleteQueryId('e.exports={operationName:"DeleteBookmark",queryId:"XYZ_789"}'),
    'XYZ_789',
  );
  assert.equal(extractDeleteQueryId('e.exports={queryId:"OTHER",operationName:"CreateBookmark"}'), null);
});
