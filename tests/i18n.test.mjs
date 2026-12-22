import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMsg, formatRelativeTime, messages, normalizeLocale } from '../src/i18n/messages.ts';

test('formatRelativeTime formats seconds, minutes, hours, and days in zh and en', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(0, 'en', now), '');
  assert.equal(formatRelativeTime(now + 5_000, 'en', now), 'just now');
  assert.equal(formatRelativeTime(now - 30_000, 'zh', now), '刚刚');
  assert.equal(formatRelativeTime(now - 60_000, 'en', now), '1 minute ago');
  assert.equal(formatRelativeTime(now - 5 * 60_000, 'zh', now), '5 分钟前');
  assert.equal(formatRelativeTime(now - 3_600_000, 'en', now), '1 hour ago');
  assert.equal(formatRelativeTime(now - 3 * 3_600_000, 'zh', now), '3 小时前');
  assert.equal(formatRelativeTime(now - 86_400_000, 'en', now), '1 day ago');
  assert.equal(formatRelativeTime(now - 5 * 86_400_000, 'en', now), '5 days ago');
  assert.equal(formatRelativeTime(now - 5 * 86_400_000, 'zh', now), '5 天前');
});

test('normalizeLocale validates supported locales', () => {
  assert.equal(normalizeLocale('zh'), 'zh');
  assert.equal(normalizeLocale('en'), 'en');
  assert.equal(normalizeLocale('fr'), null);
  assert.equal(normalizeLocale(null), null);
});

test('formatMsg interpolates known keys and blanks unknown keys', () => {
  assert.equal(formatMsg('Synced {added} / {n}', { added: 3, n: 20 }), 'Synced 3 / 20');
  assert.equal(formatMsg('Hello {missing}!', {}), 'Hello !');
});

test('zh and en message dictionaries have identical keys and placeholder variables', () => {
  const zhKeys = Object.keys(messages.zh).sort();
  const enKeys = Object.keys(messages.en).sort();
  assert.deepEqual(zhKeys, enKeys);

  const extractPlaceholders = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
  for (const key of zhKeys) {
    const zhPh = extractPlaceholders(messages.zh[key]);
    const enPh = extractPlaceholders(messages.en[key]);
    assert.deepEqual(zhPh, enPh, `Placeholder mismatch for i18n key "${key}"`);
  }
});
