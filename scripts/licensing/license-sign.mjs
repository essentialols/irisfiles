/**
 * Signing side of IrisFiles licence keys. Runs wherever the owner keeps the
 * private key (their machine, or the licensing service). Never loaded by the
 * site: `scripts/` is kept out of the deploy by .vercelignore.
 */
import { createHash, webcrypto } from 'node:crypto';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const PREFIX = 'IRIS1';

export async function generateKeyPair() {
  const pair = await webcrypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const publicJwk = await webcrypto.subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicJwk, privateJwk };
}

export async function signLicense(payload, privateJwk) {
  const key = await webcrypto.subtle.importKey('jwk', privateJwk, ALG, false, ['sign']);
  const body = `${PREFIX}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  const signature = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(body));
  return `${body}.${Buffer.from(signature).toString('base64url')}`;
}

/**
 * One payment, one licence id, with no database: the id is a hash of the
 * payment's own id. Claiming twice gives the same licence, and a refund event,
 * which carries the same payment id, can revoke it without any lookup.
 */
export function licenseIdFor(paymentId) {
  if (typeof paymentId !== 'string' || !paymentId) throw new Error('A payment id is required');
  return `lic_${createHash('sha256').update(`irisfiles-license:${paymentId}`).digest('hex').slice(0, 24)}`;
}
