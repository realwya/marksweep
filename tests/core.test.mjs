import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareDeckItems,
  mergeIncomingDeckItems,
  orderDeckRows,
} from '../src/core/deck-order.ts';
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
  extractCursorFromUrl,
  extractDeleteMutationInfo,
  hasFatalGraphqlErrors,
  isAbsTwimgJsUrl,
  isActiveSyncPhase,
  isBookmarksGraphqlUrl,
  isBookmarksPath,
  isBookmarksTemplateUrl,
  isBookmarksUrl,
  isLiveSyncStatus,
  prioritizeBundles,
  SYNC_STATUS_TTL_MS,
} from '../src/core/sync-utils.ts';

const origin = (scheme, host) => `${scheme}://${host}`;
const X_HOST = ['x', 'com'].join('.');
const API_X_HOST = ['api', 'x', 'com'].join('.');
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

  assert.equal(isBookmarksGraphqlUrl(`${origin('https', X_HOST)}/i/api/graphql/abc/Bookmarks?variables=%7B%7D`), true);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', X_HOST)}/i/api/graphql/fHKoSa-2dbV1UbhUy3EvcA/BookmarkSearchTimeline?variables=%7B%7D`), true);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', API_X_HOST)}/graphql/U9YyL0PH-6cXMwM1DuTZWQ/BookmarkTimeline?variables=%7B%7D`), true);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', API_X_HOST)}/graphql/abc/bookmarkTimelinesAllQuery?variables=%7B%7D`), true);
  assert.equal(isBookmarksGraphqlUrl('/i/api/graphql/abc/Bookmarks?variables=%7B%7D'), true);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', API_X_HOST)}/graphql/abc/likesQuery`), false);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkDelete`), false);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', X_HOST)}/i/api/graphql/abc/BookmarkFolderTimeline`), false);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', X_HOST)}/i/api/graphql/abc/CreateBookmark`), false);
  assert.equal(isBookmarksGraphqlUrl(`${origin('http', X_HOST)}/i/api/graphql/abc/Bookmarks`), false);
  assert.equal(isBookmarksGraphqlUrl(`${origin('https', 'example.com')}/i/api/graphql/abc/Bookmarks`), false);
  assert.equal(isBookmarksGraphqlUrl(null), false);

  assert.equal(isBookmarksTemplateUrl(`${origin('https', X_HOST)}/i/api/graphql/abc/Bookmarks?variables=%7B%7D`), true);
  assert.equal(isBookmarksTemplateUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline?variables=%7B%7D`), true);
  assert.equal(isBookmarksTemplateUrl(`${origin('https', API_X_HOST)}/graphql/abc/bookmarkTimelinesAllQuery?variables=%7B%7D`), true);
  assert.equal(isBookmarksTemplateUrl(`${origin('https', X_HOST)}/i/api/graphql/abc/BookmarkSearchTimeline?variables=%7B%7D`), false);
  assert.equal(isBookmarksTemplateUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkDelete`), false);

  assert.equal(
    extractCursorFromUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline?variables=${encodeURIComponent(JSON.stringify({ count: 20, cursor: 'CUR_ABC' }))}`),
    'CUR_ABC',
  );
  assert.equal(
    extractCursorFromUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline?variables=${encodeURIComponent(JSON.stringify({ count: 20, cursor: null }))}`),
    null,
  );
  assert.equal(
    extractCursorFromUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline?variables=${encodeURIComponent(JSON.stringify({ count: 20 }))}`),
    null,
  );
  assert.equal(extractCursorFromUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline?variables=bad-json`), null);
  assert.equal(extractCursorFromUrl(`${origin('https', API_X_HOST)}/graphql/abc/BookmarkTimeline`), null);

  assert.equal(hasFatalGraphqlErrors(null, 0, null), true);
  assert.equal(hasFatalGraphqlErrors('invalid', 0, null), true);
  assert.equal(hasFatalGraphqlErrors({ errors: [{ message: 'boom' }] }, 0, null), true);
  assert.equal(hasFatalGraphqlErrors({ errors: [{ message: 'partial' }], data: {} }, 5, null), false);
  assert.equal(hasFatalGraphqlErrors({ errors: [{ message: 'partial' }], data: {} }, 0, 'NEXT_CUR'), false);
  assert.equal(hasFatalGraphqlErrors({ data: {} }, 0, null), false);

  const absOrigin = origin('https', ABS_HOST);
  assert.equal(isAbsTwimgJsUrl(`${absOrigin}/responsive-web/client-web/main.123.js`), true);
  assert.equal(isAbsTwimgJsUrl(`${origin('http', ABS_HOST)}/main.js`), false);
  assert.equal(isAbsTwimgJsUrl(`${absOrigin}/styles.css`), false);

  const sorted = prioritizeBundles([
    `${origin('https', 'other.example')}/main.js`,
    `${absOrigin}/other.js`,
    `${absOrigin}/responsive-web/client-web/chunk.js`,
    `${absOrigin}/x-web/x-web/assets/deed97f77.js`,
    `${absOrigin}/responsive-web/client-web/bookmarks.abc.js`,
    `${absOrigin}/responsive-web/client-web/main.def.js`,
    `${absOrigin}/responsive-web/client-web/main.def.js`,
  ]);
  assert.deepEqual(sorted, [
    `${absOrigin}/responsive-web/client-web/main.def.js`,
    `${absOrigin}/responsive-web/client-web/bookmarks.abc.js`,
    `${absOrigin}/x-web/x-web/assets/deed97f77.js`,
    `${absOrigin}/responsive-web/client-web/chunk.js`,
    `${absOrigin}/other.js`,
  ]);

  assert.deepEqual(
    extractDeleteMutationInfo('e.exports={queryId:"ABC_123",operationName:"DeleteBookmark"}'),
    { queryId: 'ABC_123', operation: 'DeleteBookmark' },
  );
  assert.deepEqual(
    extractDeleteMutationInfo('e.exports={operationName:"DeleteBookmark",queryId:"XYZ_789"}'),
    { queryId: 'XYZ_789', operation: 'DeleteBookmark' },
  );
  assert.deepEqual(
    extractDeleteMutationInfo('params:{id:`jTTS9lZmxUq-eYwmY8pHiA`,metadata:{},name:`BookmarkDelete`,operationKind:`mutation`,text:null}'),
    { queryId: 'jTTS9lZmxUq-eYwmY8pHiA', operation: 'BookmarkDelete' },
  );
  assert.equal(extractDeleteMutationInfo('e.exports={queryId:"OTHER",operationName:"CreateBookmark"}'), null);
});

test('parseBookmarksPayload supports x-web Relay BookmarkTimeline payload format', () => {
  const mediaOrigin = origin('https', PBS_HOST);
  const shortOrigin = origin('https', TCO_HOST);
  const payload = {
    data: {
      bookmark_timeline_v2: {
        timeline: {
          instructions: [
            {
              __typename: 'TimelineAddEntries',
              entries: [
                {
                  entry_id: 'tweet-900',
                  sort_index: '1884995942701467066',
                  content: {
                    __typename: 'TimelineTimelineItem',
                    itemContent: {
                      tweet_results: {
                        result: {
                          __typename: 'Tweet',
                          rest_id: '900',
                          core: {
                            user_results: {
                              result: {
                                avatar: { image_url: `${mediaOrigin}/profile_images/9/u.jpg` },
                                core: { name: 'Relay User', screen_name: 'relayuser' },
                              },
                            },
                          },
                          details: {
                            created_at_ms: 1797516749000,
                            full_text: `Hello 🚀 ${shortOrigin}/ext9 ${shortOrigin}/pic9`,
                          },
                          media_entities2: [
                            {
                              media_url_https: `${mediaOrigin}/media/m9.jpg`,
                              indices: [26, 43],
                            },
                          ],
                          url_entities: [
                            {
                              url: `${shortOrigin}/ext9`,
                              expanded_url: `${origin('https', 'example.org')}/post`,
                              display_url: 'example.org/post',
                            },
                          ],
                          quoted_tweet_results: {
                            result: {
                              __typename: 'Tweet',
                              rest_id: '901',
                              core: {
                                user_results: {
                                  result: {
                                    core: { name: 'Quoted Relay', screen_name: 'qrelay' },
                                  },
                                },
                              },
                              details: {
                                created_at_ms: 1797253582000,
                                full_text: 'Quoted body',
                              },
                              legacy: { entities: {} },
                            },
                          },
                          legacy: {
                            entities: {
                              media: [{ expanded_url: `${origin('https', X_HOST)}/relayuser/status/900/photo/1` }],
                            },
                          },
                        },
                      },
                    },
                  },
                },
                {
                  entry_id: 'cursor-bottom-1883242082422515158',
                  sort_index: '1883242082422515158',
                  content: {
                    __typename: 'TimelineTimelineCursor',
                    cursor_type: 'Bottom',
                    value: 'RELAY_CURSOR_NEXT',
                  },
                },
              ],
            },
          ],
        },
      },
    },
  };

  const { items, bottom } = parseBookmarksPayload(payload);
  assert.equal(bottom, 'RELAY_CURSOR_NEXT');
  assert.equal(items.length, 1);
  assert.equal(items[0].tweetId, '900');
  assert.equal(items[0].sortIndex, '1884995942701467066');
  assert.equal(items[0].createdAt, 1797516749000);
  assert.equal(items[0].text, `Hello 🚀 ${shortOrigin}/ext9 ${shortOrigin}/pic9`);
  assert.deepEqual(items[0].mediaUrls, [`${mediaOrigin}/media/m9.jpg`]);
  assert.ok(items[0].mediaLinks?.includes(`${shortOrigin}/pic9`));
  assert.equal(items[0].links?.length, 1);
  assert.equal(items[0].links?.[0].expanded, `${origin('https', 'example.org')}/post`);
  assert.equal(items[0].quoted?.tweetId, '901');
  assert.equal(items[0].quoted?.text, 'Quoted body');
  assert.equal(items[0].quoted?.createdAt, 1797253582000);
});

const mkDeckItem = (tweetId, orderNum, skippedAt) => ({
  tweetId,
  bookmarkOrder: String(orderNum).padStart(24, '0'),
  ...(skippedAt !== undefined ? { skippedAt } : {}),
});

test('orderDeckRows sorts fresh items by bookmarkOrder desc then skipped items by skippedAt asc', () => {
  const ordered = orderDeckRows([
    mkDeckItem('skip-late', 90, 200),
    mkDeckItem('fresh-old', 10),
    mkDeckItem('skip-early-b', 50, 100),
    mkDeckItem('fresh-new', 30),
    mkDeckItem('skip-early-a', 80, 100),
    mkDeckItem('fresh-mid', 20),
  ]);
  assert.deepEqual(
    ordered.map((r) => r.tweetId),
    ['fresh-new', 'fresh-mid', 'fresh-old', 'skip-early-a', 'skip-early-b', 'skip-late'],
  );
  assert.ok(compareDeckItems(mkDeckItem('a', 20), mkDeckItem('b', 10)) < 0);
  assert.ok(compareDeckItems(mkDeckItem('a', 10), mkDeckItem('b', 20)) > 0);
  assert.equal(compareDeckItems(mkDeckItem('a', 10), mkDeckItem('b', 10)), 0);
});

test('mergeIncomingDeckItems keeps multi-page sync in descending bookmarkOrder after current card', () => {
  const page1 = [mkDeckItem('1', 900), mkDeckItem('2', 800), mkDeckItem('3', 700)];
  const page2 = [mkDeckItem('4', 600), mkDeckItem('5', 500), mkDeckItem('6', 400)];
  const page3 = [mkDeckItem('7', 300), mkDeckItem('8', 200), mkDeckItem('9', 100)];

  let deck = page1;
  deck = mergeIncomingDeckItems(deck, 0, [...page1, ...page2], page2);
  deck = mergeIncomingDeckItems(deck, 0, [...page1, ...page2, ...page3], page3);
  assert.deepEqual(
    deck.map((r) => r.tweetId),
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
  );
});

test('mergeIncomingDeckItems keeps current card fixed when newer bookmarks arrive', () => {
  const existing = [mkDeckItem('c1', 500), mkDeckItem('c2', 400), mkDeckItem('c3', 300)];
  const newer = [mkDeckItem('n1', 900), mkDeckItem('n2', 800)];
  const merged = mergeIncomingDeckItems(existing, 0, [...newer, ...existing], newer);
  assert.deepEqual(
    merged.map((r) => r.tweetId),
    ['c1', 'n1', 'n2', 'c2', 'c3'],
  );
});

test('mergeIncomingDeckItems handles finished round, skipped tail order, dedup, and refreshed bookmarkOrder', () => {
  const prev = [
    mkDeckItem('done-1', 900),
    mkDeckItem('done-2', 800),
    mkDeckItem('tail-old', 200),
    mkDeckItem('tail-skipped', 600, 150),
  ];
  const incomingRows = [
    mkDeckItem('done-1', 900),
    mkDeckItem('done-2', 800),
    mkDeckItem('tail-old', 500),
    mkDeckItem('tail-skipped', 600, 150),
    mkDeckItem('added-fresh', 300),
    mkDeckItem('added-skipped-early', 100, 50),
  ];
  const added = [
    mkDeckItem('done-1', 900),
    mkDeckItem('added-fresh', 300),
    mkDeckItem('added-skipped-early', 100, 50),
  ];

  // Active card at index 1 keeps done-1 and done-2 fixed; tail is sorted and deduped with refreshed order
  const mergedActive = mergeIncomingDeckItems(prev, 1, incomingRows, added);
  assert.deepEqual(
    mergedActive.map((r) => r.tweetId),
    ['done-1', 'done-2', 'tail-old', 'added-fresh', 'added-skipped-early', 'tail-skipped'],
  );
  assert.equal(mergedActive[2].bookmarkOrder, String(500).padStart(24, '0'));

  // Finished round (pos >= prev.length) appends added sorted at the end without touching prev
  const mergedFinished = mergeIncomingDeckItems(
    [mkDeckItem('done-1', 900), mkDeckItem('done-2', 800)],
    2,
    [mkDeckItem('done-1', 900), mkDeckItem('done-2', 800), mkDeckItem('new-old', 100), mkDeckItem('new-high', 400)],
    [mkDeckItem('new-old', 100), mkDeckItem('new-high', 400)],
  );
  assert.deepEqual(
    mergedFinished.map((r) => r.tweetId),
    ['done-1', 'done-2', 'new-high', 'new-old'],
  );
});
