/**
 * The two places the licensing service touches Stripe, written against
 * Stripe's HTTP documentation with no SDK so there is nothing to install:
 * checking a webhook's signature, and reading one Checkout Session.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Stripe signs `${timestamp}.${rawBody}` with the endpoint secret (HMAC-SHA256)
 * and sends `Stripe-Signature: t=<timestamp>,v1=<hex>[,v1=<hex>...]`. The check
 * must run on the raw request body: a re-serialised JSON body will not match.
 */
export function verifyStripeSignature(rawBody, header, secret, { now = Date.now() / 1000, tolerance = 300 } = {}) {
  if (!secret || typeof header !== 'string' || typeof rawBody !== 'string') return false;
  let timestamp = null;
  const candidates = [];
  for (const part of header.split(',')) {
    const [key, value] = part.split('=', 2);
    if (key === 't') timestamp = value;
    else if (key === 'v1' && /^[0-9a-f]{64}$/.test(value || '')) candidates.push(value);
  }
  if (!/^\d+$/.test(timestamp || '') || candidates.length === 0) return false;
  if (Math.abs(now - Number(timestamp)) > tolerance) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest();
  return candidates.some(hex => timingSafeEqual(Buffer.from(hex, 'hex'), expected));
}

/** Reads one Checkout Session. Returns null when Stripe says there is none. */
export function stripeClient(secretKey, fetchImpl = fetch) {
  return {
    async retrieveSession(sessionId) {
      if (!/^cs_[A-Za-z0-9_]+$/.test(String(sessionId || ''))) return null;
      const res = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${sessionId}`, {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Stripe answered ${res.status}`);
      return res.json();
    },
  };
}
