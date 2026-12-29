// What "has Pro" means in a browser: a stored key that still verifies. And the
// promise that goes with the off switch: while off, nothing is read or fetched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LICENSE_STORAGE_KEY, proStatus, activateLicense, clearLicense } from '../js/pro.js';
import { generateKeyPair, signLicense } from '../scripts/licensing/license-sign.mjs';
import { fakeStorage } from './helpers/fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 29) / 1000;
const keys = await generateKeyPair();
const LIVE = {
  enabled: true, productName: 'IrisFiles Pro', priceLabel: '$19 once', refundNote: 'Refund within 14 days.',
  checkoutUrl: 'https://buy.example/x', publicKeyJwk: keys.publicJwk, revocationUrl: '/data/revoked-licenses.json',
};
const token = await signLicense({ id: 'lic_1', plan: 'pro', iat: NOW }, keys.privateJwk);
const listFetch = ids => async () => ({ ok: true, json: async () => ({ revoked: ids }) });
const env = (over = {}) => ({ cfg: LIVE, storage: fakeStorage(), now: () => NOW, fetchImpl: listFetch([]), ...over });

test('switched off: no storage read, no network request, never active', async () => {
  let touched = 0;
  const storage = { getItem() { touched++; return token; }, setItem() { touched++; } };
  const fetchImpl = async () => { touched++; return { ok: true, json: async () => ({ revoked: [] }) }; };
  const status = await proStatus({ cfg: { ...LIVE, enabled: false }, storage, now: () => NOW, fetchImpl });
  assert.deepEqual([status.live, status.active], [false, false]);
  assert.equal(touched, 0);
});

test('live with no key: not active, and the revocation list is not fetched', async () => {
  let fetched = 0;
  const status = await proStatus(env({ fetchImpl: async () => { fetched++; return { ok: true, json: async () => ({}) }; } }));
  assert.deepEqual([status.live, status.active, status.reason], [true, false, 'no-license']);
  assert.equal(fetched, 0);
});

test('activating a valid key stores it and makes Pro active', async () => {
  const e = env();
  const result = await activateLicense(token, e);
  assert.equal(result.valid, true);
  assert.equal(e.storage.getItem(LICENSE_STORAGE_KEY), token);
  assert.equal((await proStatus(e)).active, true);
});

test('an invalid key is refused and not stored', async () => {
  const e = env();
  const result = await activateLicense(`${token.slice(0, -4)}AAAA`, e);
  assert.equal(result.valid, false);
  assert.equal(e.storage.getItem(LICENSE_STORAGE_KEY), null);
});

test('a key on the revocation list stops working', async () => {
  const e = env({ fetchImpl: listFetch(['lic_1']) });
  e.storage.setItem(LICENSE_STORAGE_KEY, token);
  const status = await proStatus(e);
  assert.deepEqual([status.active, status.reason], [false, 'revoked']);
});

test('offline, or with the list unreachable, a paid key keeps working', async () => {
  for (const fetchImpl of [async () => { throw new Error('offline'); }, async () => ({ ok: false, json: async () => ({}) }), async () => ({ ok: true, json: async () => 'nonsense' })]) {
    const e = env({ fetchImpl });
    e.storage.setItem(LICENSE_STORAGE_KEY, token);
    assert.equal((await proStatus(e)).active, true);
  }
});

test('an expired pass is not active and says why', async () => {
  const pass = await signLicense({ id: 'lic_2', plan: 'pro', iat: NOW - 10 * 86400, exp: NOW - 3 * 86400 }, keys.privateJwk);
  const e = env();
  e.storage.setItem(LICENSE_STORAGE_KEY, pass);
  const status = await proStatus(e);
  assert.deepEqual([status.active, status.reason], [false, 'expired']);
});

test('a stored value that was tampered with is not active', async () => {
  const e = env();
  e.storage.setItem(LICENSE_STORAGE_KEY, 'IRIS1.e30.AAAA');
  assert.equal((await proStatus(e)).active, false);
});

test('storage that throws is treated as no key', async () => {
  const e = env({ storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } } });
  assert.equal((await proStatus(e)).reason, 'no-license');
  const result = await activateLicense(token, e);
  assert.deepEqual([result.valid, result.stored], [true, false]);
});

test('removing the key turns Pro off again', async () => {
  const e = env();
  await activateLicense(token, e);
  clearLicense(e);
  assert.equal((await proStatus(e)).active, false);
});

test('a revocation list that never answers does not hold a paid key up', async () => {
  const hanging = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const e = env({ fetchImpl: hanging, revocationTimeoutMs: 20 });
  e.storage.setItem(LICENSE_STORAGE_KEY, token);
  const started = Date.now();
  const status = await proStatus(e);
  assert.equal(status.active, true);
  assert.ok(Date.now() - started < 1500, 'gave up on the list quickly');
});

test('when the browser cannot store the key, it still works until the page is closed', async () => {
  const memory = {};
  const e = env({ storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} }, memory });
  assert.equal((await proStatus(e)).active, false);
  const result = await activateLicense(token, e);
  assert.deepEqual([result.valid, result.stored], [true, false]);
  assert.equal((await proStatus(e)).active, true);
  clearLicense(e);
  assert.equal((await proStatus(e)).active, false);
});
