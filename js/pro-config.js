/**
 * IrisFiles - paid tier switch. Ships OFF.
 *
 * While `enabled` is false nothing about a paid tier is loaded, shown or
 * stored, and the site behaves exactly as the free site always has.
 * scripts/licensing/README.md says what to set, in which order, before turning
 * it on. The price is the owner's decision; no default is offered here.
 */
export const PRO = {
  enabled: false,
  productName: 'IrisFiles Pro',
  // What the buyer pays, as shown on the offer, e.g. '$19 once'.
  priceLabel: '',
  // The refund terms in one plain sentence, shown beside the price.
  refundNote: '',
  // Hosted checkout page (https), e.g. a Stripe Payment Link.
  checkoutUrl: '',
  // PUBLIC half of the signing key, printed by scripts/licensing/keygen.mjs.
  publicKeyJwk: null,
  // Licence ids that were refunded or disputed. Same-origin static file.
  revocationUrl: '/data/revoked-licenses.json',
};

/**
 * Live means buyable: an offer without a price, refund terms, a checkout or a
 * key to verify what was bought is worse than no offer, so a half-filled
 * config stays hidden.
 */
export function proIsLive(cfg = PRO) {
  if (!cfg || cfg.enabled !== true) return false;
  if (!cfg.priceLabel || !cfg.refundNote || !/^https:\/\//.test(cfg.checkoutUrl || '')) return false;
  const key = cfg.publicKeyJwk;
  if (!key || key.kty !== 'EC' || key.crv !== 'P-256' || !key.x || !key.y) return false;
  if ('d' in key) return false; // a private key must never ship to browsers
  return true;
}
