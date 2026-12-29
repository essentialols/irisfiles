/**
 * IrisFiles - licence key check.
 *
 * A licence is `IRIS1.<payload>.<signature>`: a small JSON payload and an
 * ECDSA P-256 signature over `IRIS1.<payload>`, both base64url. The browser
 * holds only the public key, so it can check a licence with no server call and
 * cannot make one. Works the same under Node (tests) and in the browser.
 *
 * Payload: { id, plan: 'pro', iat, exp? } with times in seconds. No name, no
 * email: the key says that something was bought, not who bought it.
 */

export const LICENSE_PREFIX = 'IRIS1';

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('not base64url');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const refuse = reason => ({ valid: false, reason, payload: null });

export async function verifyLicense(token, publicKeyJwk, { now = Date.now() / 1000, revoked = [] } = {}) {
  if (!publicKeyJwk) return refuse('no-public-key');
  if (typeof token !== 'string') return refuse('malformed');
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) return refuse('malformed');

  let payload;
  try {
    const signature = fromBase64Url(parts[2]);
    const key = await crypto.subtle.importKey(
      'jwk', publicKeyJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
    );
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, signed);
    if (!ok) return refuse('bad-signature');
    payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
  } catch {
    return refuse('malformed');
  }

  if (!payload || typeof payload.id !== 'string' || !payload.id || payload.plan !== 'pro') return refuse('bad-payload');
  if (payload.exp != null && !(Number(payload.exp) >= now)) return { valid: false, reason: 'expired', payload };
  if (revoked.includes(payload.id)) return { valid: false, reason: 'revoked', payload };
  return { valid: true, reason: null, payload };
}

/** The checkout hands the key back as `#license=...`; a fragment never reaches a server log. */
export function licenseFromHash(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return params.get('license') || null;
}
