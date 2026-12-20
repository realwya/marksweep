import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAlreadyGoneError,
  jitter,
  QueueError,
  sleepAbortable,
  unbookmarkOne,
} from '../src/core/unbookmark.ts';

test('isAlreadyGoneError recognizes known X error codes and messages', () => {
  assert.equal(isAlreadyGoneError({ code: 34 }), true);
  assert.equal(isAlreadyGoneError({ code: 144 }), true);
  assert.equal(isAlreadyGoneError({ message: 'No status found with that ID' }), true);
  assert.equal(isAlreadyGoneError({ message: 'Tweet does not exist' }), true);
  assert.equal(isAlreadyGoneError({ code: 88, message: 'Rate limit exceeded' }), false);
  assert.equal(isAlreadyGoneError(undefined), false);
});

test('jitter slows down when rate limit remaining is <= 10', () => {
  for (let i = 0; i < 20; i++) {
    const fast = jitter(50);
    assert.ok(fast >= 400 && fast <= 900);
    const slow = jitter(5);
    assert.ok(slow >= 1500 && slow <= 3000);
  }
});

test('sleepAbortable resolves immediately when aborted', async () => {
  const ac = new AbortController();
  const started = Date.now();
  setTimeout(() => ac.abort(), 15);
  await sleepAbortable(5000, ac.signal);
  assert.ok(Date.now() - started < 500);
});

test('unbookmarkOne maps HTTP status codes and GraphQL errors accurately', async () => {
  const origFetch = globalThis.fetch;
  const cred = { ct0: 'csrf-token', deleteQueryId: 'QID_1' };

  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: { tweet_bookmark_delete: 'Done' } }), {
        status: 200,
        headers: { 'x-rate-limit-remaining': '42' },
      });
    assert.deepEqual(await unbookmarkOne('123', cred), { rateLimitRemaining: 42 });

    globalThis.fetch = async () => new Response('', { status: 429 });
    await assert.rejects(() => unbookmarkOne('123', cred), (e) => e instanceof QueueError && e.code === 'rate-limited');

    globalThis.fetch = async () => new Response('', { status: 403 });
    await assert.rejects(() => unbookmarkOne('123', cred), (e) => e instanceof QueueError && e.code === 'auth');

    globalThis.fetch = async () => new Response('', { status: 404 });
    await assert.rejects(() => unbookmarkOne('123', cred), (e) => e instanceof QueueError && e.code === 'stale-qid');

    globalThis.fetch = async () => new Response('<html>login</html>', { status: 200 });
    await assert.rejects(() => unbookmarkOne('123', cred), (e) => e instanceof QueueError && e.code === 'auth');

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ errors: [{ code: 144, message: 'No status found' }] }), {
        status: 200,
        headers: { 'x-rate-limit-remaining': '19' },
      });
    assert.deepEqual(await unbookmarkOne('123', cred), { rateLimitRemaining: 19, alreadyGone: true });

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ errors: [{ code: 999, message: 'Unknown failure' }] }), { status: 200 });
    await assert.rejects(() => unbookmarkOne('123', cred), (e) => e instanceof QueueError && e.code === 'graphql');

    let capturedUrl = '';
    let capturedBody = null;
    globalThis.fetch = async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ data: { tweet_bookmark_delete: 'Done' } }), { status: 200 });
    };
    await unbookmarkOne('456', { ct0: 'csrf-token', deleteQueryId: 'RELAY_QID', deleteOp: 'BookmarkDelete' });
    assert.equal(capturedUrl, 'https://api.x.com/graphql/RELAY_QID/BookmarkDelete');
    assert.deepEqual(capturedBody, { variables: { tweetId: '456' }, queryId: 'RELAY_QID' });
  } finally {
    globalThis.fetch = origFetch;
  }
});
