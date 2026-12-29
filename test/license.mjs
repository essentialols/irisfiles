// Licence keys are checked in the browser with no server call, so everything
// rests on the signature check. Each test names the forgery or mistake it stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyLicense, licenseFromHash, LICENSE_PREFIX } from '../js/license.js';
import { PRO, proIsLive } from '../js/pro-config.js';
import { generateKeyPair, signLicense, licenseIdFor } from '../scripts/licensing/license-sign.mjs';

const NOW = Date.UTC(2026, 11, 29) / 1000;
const keys = await generateKeyPair();
const other = await generateKeyPair();
const good = await signLicense({ id: 'lic_abc', plan: 'pro', iat: NOW }, keys.privateJwk);

test('a key signed by the owner verifies', async () => {
  const result = await verifyLicense(good, keys.publicJwk, { now: NOW });
  assert.equal(result.valid, true);
  assert.equal(result.payload.id, 'lic_abc');
  assert.equal(result.payload.plan, 'pro');
});

test('a key signed with someone else\'s private key is refused', async () => {
  const forged = await signLicense({ id: 'lic_abc', plan: 'pro', iat: NOW }, other.privateJwk);
  const result = await verifyLicense(forged, keys.publicJwk, { now: NOW });
  assert.deepEqual([result.valid, result.reason], [false, 'bad-signature']);
});

test('editing the payload of a real key breaks it', async () => {
  const [prefix, , sig] = good.split('.');
  const payload = Buffer.from(JSON.stringify({ id: 'lic_other', plan: 'pro', iat: NOW })).toString('base64url');
  const result = await verifyLicense(`${prefix}.${payload}.${sig}`, keys.publicJwk, { now: NOW });
  assert.deepEqual([result.valid, result.reason], [false, 'bad-signature']);
});

test('a pass with an end date works until that date and not after', async () => {
  const pass = await signLicense({ id: 'lic_week', plan: 'pro', iat: NOW, exp: NOW + 7 * 86400 }, keys.privateJwk);
  assert.equal((await verifyLicense(pass, keys.publicJwk, { now: NOW + 6 * 86400 })).valid, true);
  const late = await verifyLicense(pass, keys.publicJwk, { now: NOW + 7 * 86400 + 1 });
  assert.deepEqual([late.valid, late.reason], [false, 'expired']);
});

test('a refunded key on the revocation list is refused', async () => {
  const result = await verifyLicense(good, keys.publicJwk, { now: NOW, revoked: ['lic_zzz', 'lic_abc'] });
  assert.deepEqual([result.valid, result.reason], [false, 'revoked']);
});

test('garbage, empty and wrong-prefix input is refused without throwing', async () => {
  for (const token of ['', null, undefined, 'hello', 'IRIS1.only-two', 'IRIS9.a.b', `${LICENSE_PREFIX}.%%%.%%%`, `${LICENSE_PREFIX}.e30.AAAA`]) {
    const result = await verifyLicense(token, keys.publicJwk, { now: NOW });
    assert.equal(result.valid, false, String(token));
  }
});

test('a signed payload with no id or the wrong plan is refused', async () => {
  const noId = await signLicense({ plan: 'pro', iat: NOW }, keys.privateJwk);
  assert.equal((await verifyLicense(noId, keys.publicJwk, { now: NOW })).reason, 'bad-payload');
  const otherPlan = await signLicense({ id: 'x', plan: 'team', iat: NOW }, keys.privateJwk);
  assert.equal((await verifyLicense(otherPlan, keys.publicJwk, { now: NOW })).reason, 'bad-payload');
});

test('with no public key configured nothing verifies', async () => {
  const result = await verifyLicense(good, null, { now: NOW });
  assert.deepEqual([result.valid, result.reason], [false, 'no-public-key']);
});

test('a key arrives in the URL fragment, which browsers never send to a server', () => {
  assert.equal(licenseFromHash(`#license=${good}`), good);
  assert.equal(licenseFromHash(`#foo=1&license=${good}`), good);
  assert.equal(licenseFromHash('#license='), null);
  assert.equal(licenseFromHash('#section'), null);
  assert.equal(licenseFromHash(''), null);
});

test('the licence id is derived from the payment, so one payment is one licence', () => {
  assert.equal(licenseIdFor('pi_123'), licenseIdFor('pi_123'));
  assert.notEqual(licenseIdFor('pi_123'), licenseIdFor('pi_124'));
  assert.match(licenseIdFor('pi_123'), /^lic_[0-9a-f]{24}$/);
  assert.throws(() => licenseIdFor(''));
});

test('the private key never appears in the shipped config and the paid tier ships switched off', () => {
  assert.equal(PRO.enabled, false);
  assert.equal(proIsLive(), false);
  assert.equal(PRO.publicKeyJwk?.d, undefined);
});

test('the paid tier stays hidden until price, refund terms, checkout link and public key are all set', () => {
  const full = { enabled: true, priceLabel: '$19 once', refundNote: 'Refund within 14 days.', checkoutUrl: 'https://buy.example/x', publicKeyJwk: keys.publicJwk };
  assert.equal(proIsLive(full), true);
  for (const missing of ['enabled', 'priceLabel', 'refundNote', 'checkoutUrl', 'publicKeyJwk']) {
    assert.equal(proIsLive({ ...full, [missing]: missing === 'enabled' ? false : '' }), false, missing);
  }
  assert.equal(proIsLive({ ...full, checkoutUrl: 'http://buy.example/x' }), false, 'checkout must be https');
  assert.equal(proIsLive({ ...full, publicKeyJwk: { ...keys.publicJwk, d: 'secret' } }), false, 'a private key in the config must not go live');
});
