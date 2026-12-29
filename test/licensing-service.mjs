// Payment handling for the paid tier, tested against built fixtures only: no
// Stripe account, key or network is touched. The rules come from Stripe's own
// documentation (signature over the raw body, safe to run twice, refunds and
// disputes revoke access) and from one product rule: no payment, no licence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyStripeSignature, stripeClient } from '../scripts/licensing/stripe.mjs';
import { handleWebhook, handleClaim, memoryStore } from '../scripts/licensing/handlers.mjs';
import { generateKeyPair, licenseIdFor } from '../scripts/licensing/license-sign.mjs';
import { verifyLicense, licenseFromHash } from '../js/license.js';

const SECRET = 'whsec_test_fixture_only';
const NOW = 1_798_500_000;
const keys = await generateKeyPair();

function signed(event, { secret = SECRET, t = NOW } = {}) {
  const rawBody = JSON.stringify(event);
  const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return { rawBody, signatureHeader: `t=${t},v1=${v1}` };
}

const paidSession = {
  id: 'cs_test_1', object: 'checkout.session', mode: 'payment',
  payment_status: 'paid', payment_intent: 'pi_test_1',
  payment_link: 'plink_pro', created: NOW - 60,
};
const completed = { id: 'evt_1', type: 'checkout.session.completed', data: { object: paidSession } };
const refunded = { id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', refunded: true } } };
const disputed = { id: 'evt_3', type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: 'pi_test_1' } } };

// --- signature -------------------------------------------------------------

test('a correctly signed event is accepted', () => {
  const { rawBody, signatureHeader } = signed(completed);
  assert.equal(verifyStripeSignature(rawBody, signatureHeader, SECRET, { now: NOW }), true);
});

test('an event signed with another secret is refused', () => {
  const { rawBody, signatureHeader } = signed(completed, { secret: 'whsec_wrong' });
  assert.equal(verifyStripeSignature(rawBody, signatureHeader, SECRET, { now: NOW }), false);
});

test('a body changed after signing is refused', () => {
  const { rawBody, signatureHeader } = signed(completed);
  assert.equal(verifyStripeSignature(rawBody.replace('pi_test_1', 'pi_test_9'), signatureHeader, SECRET, { now: NOW }), false);
});

test('a replayed old event is refused', () => {
  const { rawBody, signatureHeader } = signed(completed, { t: NOW - 301 });
  assert.equal(verifyStripeSignature(rawBody, signatureHeader, SECRET, { now: NOW }), false);
});

test('missing or malformed signature headers are refused without throwing', () => {
  const { rawBody } = signed(completed);
  for (const header of [undefined, '', 't=abc,v1=00', 'v1=00', `t=${NOW}`, `t=${NOW},v1=zz`]) {
    assert.equal(verifyStripeSignature(rawBody, header, SECRET, { now: NOW }), false, String(header));
  }
  assert.equal(verifyStripeSignature(rawBody, signed(completed).signatureHeader, '', { now: NOW }), false, 'empty secret');
});

test('during a secret rotation any one matching signature is enough', () => {
  const { rawBody, signatureHeader } = signed(completed);
  const withOld = signatureHeader.replace(',v1=', `,v1=${'0'.repeat(64)},v1=`);
  assert.equal(verifyStripeSignature(rawBody, withOld, SECRET, { now: NOW }), true);
});

// --- webhook ---------------------------------------------------------------

test('an unsigned webhook changes nothing and answers 400', async () => {
  const store = memoryStore();
  const res = await handleWebhook({ rawBody: JSON.stringify(refunded), signatureHeader: 't=1,v1=00', secret: SECRET, store, now: NOW });
  assert.equal(res.status, 400);
  assert.deepEqual(await store.revokedIds(), []);
});

test('a refund revokes the licence of that payment', async () => {
  const store = memoryStore();
  const res = await handleWebhook({ ...signed(refunded), secret: SECRET, store, now: NOW });
  assert.equal(res.status, 200);
  assert.deepEqual(await store.revokedIds(), [licenseIdFor('pi_test_1')]);
});

test('a dispute revokes it too', async () => {
  const store = memoryStore();
  await handleWebhook({ ...signed(disputed), secret: SECRET, store, now: NOW });
  assert.deepEqual(await store.revokedIds(), [licenseIdFor('pi_test_1')]);
});

test('the same event delivered twice, or at the same moment, is applied once', async () => {
  const store = memoryStore();
  const args = { ...signed(refunded), secret: SECRET, store, now: NOW };
  const results = await Promise.all([handleWebhook(args), handleWebhook(args), handleWebhook(args)]);
  assert.deepEqual(results.map(r => r.status), [200, 200, 200]);
  assert.deepEqual(await store.revokedIds(), [licenseIdFor('pi_test_1')]);
  assert.equal(store.appliedCount(), 1);
});

test('a refund that arrives before the purchase event still wins', async () => {
  const store = memoryStore();
  await handleWebhook({ ...signed(refunded), secret: SECRET, store, now: NOW });
  await handleWebhook({ ...signed(completed), secret: SECRET, store, now: NOW });
  assert.equal(await store.isRevoked(licenseIdFor('pi_test_1')), true);
});

test('event types the service does not use are acknowledged and ignored', async () => {
  const store = memoryStore();
  const res = await handleWebhook({ ...signed({ id: 'evt_9', type: 'customer.created', data: { object: {} } }), secret: SECRET, store, now: NOW });
  assert.equal(res.status, 200);
  assert.deepEqual(await store.revokedIds(), []);
});

test('a signed body that is not an event answers 400', async () => {
  const store = memoryStore();
  const res = await handleWebhook({ ...signed({ hello: 'world' }), secret: SECRET, store, now: NOW });
  assert.equal(res.status, 400);
});

// --- claim: the buyer comes back from checkout and gets the key --------------

const stripeWith = session => ({ retrieveSession: async id => (id === session.id ? session : null) });
const claimArgs = (session, store = memoryStore()) => ({
  sessionId: session.id, stripe: stripeWith(session), privateJwk: keys.privateJwk,
  siteUrl: 'https://irisfiles.com', store, now: NOW, paymentLink: 'plink_pro',
});

test('a paid checkout is answered with a redirect that carries a valid key in the fragment', async () => {
  const res = await handleClaim(claimArgs(paidSession));
  assert.equal(res.status, 302);
  const location = new URL(res.headers.Location);
  assert.equal(location.origin + location.pathname, 'https://irisfiles.com/');
  assert.equal(location.search, '', 'the key must not be in the query string, which servers log');
  const token = licenseFromHash(location.hash);
  const check = await verifyLicense(token, keys.publicJwk, { now: NOW });
  assert.equal(check.valid, true);
  assert.equal(check.payload.id, licenseIdFor('pi_test_1'));
});

test('claiming the same checkout again gives the same licence, not a second one', async () => {
  const first = await handleClaim(claimArgs(paidSession));
  const second = await handleClaim(claimArgs(paidSession));
  const id = async res => (await verifyLicense(licenseFromHash(new URL(res.headers.Location).hash), keys.publicJwk, { now: NOW })).payload.id;
  assert.equal(await id(first), await id(second));
});

test('no payment, no licence', async () => {
  for (const session of [
    { ...paidSession, payment_status: 'unpaid' },
    { ...paidSession, payment_status: 'no_payment_required' },
    { ...paidSession, mode: 'subscription' },
    { ...paidSession, payment_intent: null },
  ]) {
    const res = await handleClaim(claimArgs(session));
    assert.equal(res.status, 402, JSON.stringify(session));
    assert.equal(res.headers?.Location, undefined);
  }
});

test('an unknown checkout id answers 404 and a missing one 400', async () => {
  assert.equal((await handleClaim({ ...claimArgs(paidSession), sessionId: 'cs_nope' })).status, 404);
  assert.equal((await handleClaim({ ...claimArgs(paidSession), sessionId: '' })).status, 400);
});

test('a refunded payment can no longer be claimed', async () => {
  const store = memoryStore();
  await handleWebhook({ ...signed(refunded), secret: SECRET, store, now: NOW });
  const res = await handleClaim(claimArgs(paidSession, store));
  assert.equal(res.status, 410);
});

test('if Stripe cannot be reached the buyer is told to retry, and gets no key', async () => {
  const res = await handleClaim({ ...claimArgs(paidSession), stripe: { retrieveSession: async () => { throw new Error('network'); } } });
  assert.equal(res.status, 503);
  assert.equal(res.headers?.Location, undefined);
});

const claimedPayload = async res => (await verifyLicense(licenseFromHash(new URL(res.headers.Location).hash), keys.publicJwk, { now: paidSession.created })).payload;

test('a time-limited pass runs from the purchase, not from the claim', async () => {
  const res = await handleClaim({ ...claimArgs(paidSession), passDays: 7 });
  assert.equal((await claimedPayload(res)).exp, paidSession.created + 7 * 86400);
});

test('claiming a pass again later does not extend it', async () => {
  const first = await claimedPayload(await handleClaim({ ...claimArgs(paidSession), passDays: 7 }));
  const late = await claimedPayload(await handleClaim({ ...claimArgs(paidSession), passDays: 7, now: NOW + 30 * 86400 }));
  assert.equal(late.exp, first.exp);
  assert.equal(late.iat, first.iat);
});

test('a paid checkout for some other product on the same account gets no licence', async () => {
  for (const session of [{ ...paidSession, payment_link: 'plink_other' }, { ...paidSession, payment_link: null }]) {
    const res = await handleClaim(claimArgs(session));
    assert.equal(res.status, 402, String(session.payment_link));
    assert.equal(res.headers?.Location, undefined);
  }
});

test('the claim handler refuses to run without knowing which product it sells', async () => {
  const res = await handleClaim({ ...claimArgs(paidSession), paymentLink: '' });
  assert.equal(res.status, 500);
  assert.equal(res.headers?.Location, undefined);
});

// --- Stripe client: the only place a secret key is used ---------------------

test('the client asks Stripe for exactly the session, with the key in the header', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => paidSession };
  };
  const session = await stripeClient('sk_test_fixture_only', fetchImpl).retrieveSession('cs_test_1');
  assert.deepEqual(session, paidSession);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.stripe.com/v1/checkout/sessions/cs_test_1');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk_test_fixture_only');
  assert.equal(calls[0].init.method ?? 'GET', 'GET');
});

test('the client returns null for an unknown session and throws on a Stripe outage', async () => {
  const notFound = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await stripeClient('sk_test_x', notFound).retrieveSession('cs_missing'), null);
  const down = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(stripeClient('sk_test_x', down).retrieveSession('cs_test_1'));
});

test('a session id that is not a plain Stripe id is never put into a URL', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return { ok: true, status: 200, json: async () => paidSession }; };
  assert.equal(await stripeClient('sk_test_x', fetchImpl).retrieveSession('../../v1/refunds'), null);
  assert.equal(called, false);
});

test('a partial refund keeps the licence; only a full refund takes it back', async () => {
  const store = memoryStore();
  const partial = { id: 'evt_4', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', refunded: false } } };
  await handleWebhook({ ...signed(partial), secret: SECRET, store, now: NOW });
  assert.deepEqual(await store.revokedIds(), []);
});

// --- owner's command-line tools --------------------------------------------

import { insideRepo } from '../scripts/licensing/keygen.mjs';
import { issue, parseArgs } from '../scripts/licensing/issue.mjs';

test('the key generator refuses any path inside the repository', () => {
  const repo = '/home/someone/irisfiles';
  for (const inside of [repo, `${repo}/private.jwk`, `${repo}/scripts/licensing/key.jwk`, `${repo}/../irisfiles/key.jwk`]) {
    assert.equal(insideRepo(inside, repo), true, inside);
  }
  for (const outside of ['/home/someone/keys/private.jwk', `${repo}-keys/private.jwk`, '/tmp/private.jwk']) {
    assert.equal(insideRepo(outside, repo), false, outside);
  }
});

test('a key issued by hand verifies, and the same sale reference gives the same licence id', async () => {
  const first = await issue({ ref: 'ko-fi order 123', privateJwk: keys.privateJwk, now: NOW });
  const again = await issue({ ref: 'ko-fi order 123', privateJwk: keys.privateJwk, now: NOW + 50 });
  assert.equal(first.id, again.id);
  const check = await verifyLicense(first.token, keys.publicJwk, { now: NOW });
  assert.equal(check.valid, true);
  assert.equal(check.payload.exp, undefined);
});

test('a hand-issued pass ends after the days given', async () => {
  const { token } = await issue({ ref: 'press key', days: 30, privateJwk: keys.privateJwk, now: NOW });
  assert.equal((await verifyLicense(token, keys.publicJwk, { now: NOW + 29 * 86400 })).valid, true);
  assert.equal((await verifyLicense(token, keys.publicJwk, { now: NOW + 31 * 86400 })).reason, 'expired');
});

test('the issue tool rejects missing or malformed arguments', () => {
  assert.throws(() => parseArgs(['--key', 'k.jwk']));
  assert.throws(() => parseArgs(['--key', 'k.jwk', '--ref', 'x', '--days', 'soon']));
  assert.throws(() => parseArgs(['key', 'k.jwk', '--ref', 'x']));
  assert.deepEqual(parseArgs(['--key', 'k.jwk', '--ref', 'x', '--days', '7']), { key: 'k.jwk', ref: 'x', days: '7' });
});

// --- publishing revocations to the static list the browsers read -------------

import { addRevoked } from '../scripts/licensing/revoke.mjs';

test('adding a refunded licence to the published list keeps earlier entries and adds no duplicate', () => {
  const start = { revoked: ['lic_aaaaaaaaaaaaaaaaaaaaaaaa'] };
  const once = addRevoked(start, ['lic_bbbbbbbbbbbbbbbbbbbbbbbb']);
  assert.deepEqual(once.revoked, ['lic_aaaaaaaaaaaaaaaaaaaaaaaa', 'lic_bbbbbbbbbbbbbbbbbbbbbbbb']);
  assert.deepEqual(addRevoked(once, ['lic_bbbbbbbbbbbbbbbbbbbbbbbb']).revoked, once.revoked);
  assert.deepEqual(start.revoked, ['lic_aaaaaaaaaaaaaaaaaaaaaaaa'], 'the input is not changed');
});

test('only real licence ids go on the published list', () => {
  assert.throws(() => addRevoked({ revoked: [] }, ['pi_123']));
  assert.throws(() => addRevoked({ revoked: [] }, ['']));
  assert.throws(() => addRevoked({ nope: true }, ['lic_bbbbbbbbbbbbbbbbbbbbbbbb']));
});

test('what the webhook recorded can be published as is', async () => {
  const store = memoryStore();
  await handleWebhook({ ...signed(refunded), secret: SECRET, store, now: NOW });
  assert.deepEqual(addRevoked({ revoked: [] }, await store.revokedIds()).revoked, [licenseIdFor('pi_test_1')]);
});
