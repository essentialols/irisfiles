/**
 * IrisFiles licensing service: two request handlers, written as plain functions
 * so any host can wrap them (a Vercel function, a Worker, a small server). They
 * are NOT deployed and nothing on the site calls them while the paid tier is
 * switched off. README.md in this directory is the go-live checklist.
 *
 *   handleClaim    the buyer's browser returns from checkout with a session id;
 *                  if that session is paid, answer with a redirect to the site
 *                  that carries the licence key in the URL fragment.
 *   handleWebhook  Stripe reports a refund or dispute; the licence of that
 *                  payment is recorded as revoked in `store`. That stops later
 *                  claims at once. Browsers that already hold the key read the
 *                  static data/revoked-licenses.json, which revoke.mjs updates
 *                  and a deploy publishes: that step is manual.
 *
 * Neither handler needs a database of customers. The licence id is a hash of
 * the payment id (license-sign.mjs), so a claim can be repeated safely and a
 * refund finds its licence without a lookup. The only state is the list of
 * revoked ids and of event ids already applied, behind `store`.
 */
import { verifyStripeSignature } from './stripe.mjs';
import { signLicense, licenseIdFor } from './license-sign.mjs';

const json = (status, body) => ({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Reference store, used by the tests. A real deployment supplies the same four
 * methods over durable storage; `applyOnce` must be atomic there too.
 */
export function memoryStore() {
  const revoked = new Map();
  const applied = new Map();
  return {
    async applyOnce(eventId, fn) {
      if (!applied.has(eventId)) applied.set(eventId, Promise.resolve().then(fn));
      return applied.get(eventId);
    },
    async revoke(licenseId, reason) { if (!revoked.has(licenseId)) revoked.set(licenseId, reason); },
    async isRevoked(licenseId) { return revoked.has(licenseId); },
    async revokedIds() { return [...revoked.keys()]; },
    appliedCount() { return applied.size; },
  };
}

export async function handleWebhook({ rawBody, signatureHeader, secret, store, now = Date.now() / 1000 }) {
  if (!verifyStripeSignature(rawBody, signatureHeader, secret, { now })) {
    return json(400, { error: 'Signature check failed' });
  }
  let event;
  try { event = JSON.parse(rawBody); } catch { return json(400, { error: 'Body is not JSON' }); }
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string') {
    return json(400, { error: 'Body is not a Stripe event' });
  }

  const object = event.data?.object || {};
  // Only a full refund takes the licence back; a partial refund is a discount.
  const revokes = (event.type === 'charge.refunded' && object.refunded === true)
    || event.type === 'charge.dispute.created';
  if (revokes && typeof object.payment_intent === 'string' && object.payment_intent) {
    await store.applyOnce(event.id, () => store.revoke(licenseIdFor(object.payment_intent), event.type));
  }
  // Everything else, a completed checkout included, needs no action here: the
  // licence is issued when the buyer claims it, straight from Stripe's record.
  return json(200, { received: true });
}

export async function handleClaim({ sessionId, stripe, privateJwk, siteUrl, store, paymentLink, now = Date.now() / 1000, passDays = null }) {
  // Without knowing which product this service sells, any paid checkout on the
  // account would earn a licence. Refuse to run rather than guess.
  if (!paymentLink) return json(500, { error: 'The licensing service is not configured.' });
  if (!sessionId) return json(400, { error: 'Missing checkout session id' });

  let session;
  try {
    session = await stripe.retrieveSession(sessionId);
  } catch {
    return json(503, { error: 'Could not reach the payment provider. Reload this page to try again; you have not been charged twice.' });
  }
  if (!session) return json(404, { error: 'Unknown checkout session' });

  const paid = session.mode === 'payment' && session.payment_status === 'paid'
    && typeof session.payment_intent === 'string' && session.payment_intent
    && session.payment_link === paymentLink;
  if (!paid) return json(402, { error: 'This checkout is not a paid purchase of this product, so there is no licence for it.' });

  const id = licenseIdFor(session.payment_intent);
  if (await store.isRevoked(id)) return json(410, { error: 'This purchase was refunded, so its licence is no longer valid.' });

  // Times come from the purchase, not from this request, so claiming again
  // later returns the same licence and cannot extend a pass.
  const iat = Number.isFinite(session.created) ? Math.floor(session.created) : Math.floor(now);
  const payload = { id, plan: 'pro', iat };
  if (passDays) payload.exp = iat + passDays * 86400;
  const token = await signLicense(payload, privateJwk);
  // Fragment, not query: browsers do not send fragments, so the key stays out
  // of server and CDN logs.
  return { status: 302, headers: { Location: `${siteUrl.replace(/\/+$/, '')}/#license=${token}` }, body: '' };
}
