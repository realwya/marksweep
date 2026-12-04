import test from 'node:test';
import assert from 'node:assert/strict';
import { formatMsg, messages, normalizeLocale } from '../src/i18n/messages.ts';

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
