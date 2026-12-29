# IrisFiles paid tier: what exists and how to turn it on

The paid tier is built and switched off. With `enabled: false` in `js/pro-config.js`, no page
loads any paid-tier code, shows a price or stores a key (`test/pro-switch.mjs` checks this). Nothing
in this directory is deployed: `scripts/` is kept out of the site by `.vercelignore`.

## What is sold

**Folder mode.** On the 31 image converter pages, a buyer picks a folder and IrisFiles converts
every matching file in it, sub-folders included, and writes each result into a folder they choose.
One file is in memory at a time, so there is no 50-file batch and no ZIP. It needs the File System
Access API, so it works in Chrome and Edge on a computer and shows no button elsewhere.

Every existing tool stays free and unchanged. Folder mode is a new capability, not a limit lifted.

## Decisions that are the owner's

1. **Price and shape.** `priceLabel` is empty on purpose. The research behind this branch found no
   study for "the right price"; its usable advice is to charge per result or per pass for a job done
   now and then, never a subscription. Both shapes work here: a one-time key (no end date) or a
   pass (`--days 7`, or `passDays` in the claim handler).
2. **Refund terms.** `refundNote` is one plain sentence shown beside the price. The offer cannot go
   live without it. For a sale of a few dollars, refunding on request costs less than a dispute.
3. **Whether to charge at all.** README and the landing FAQ say there is no reason to charge. That
   copy has to change on the day the switch goes on (see step 6).
4. **Operator name and a contact address.** A stranger about to pay looks for both. Neither is on
   the site today. `contactEmail` in `js/site-config.js` also routes "report a problem" to mail.

The gate is honest-buyer only: the site is MIT-licensed and runs in the browser, so anyone can
remove the check in their own copy. The key proves a purchase to the official site, nothing more.

## How a key works

A licence key is `IRIS1.<payload>.<signature>`, signed with an ECDSA P-256 private key that only
the owner holds. The site carries the public key and checks keys in the browser with no server
call (`js/license.js`). The payload is `{ id, plan, iat, exp? }`: no name, no email.

Refunded keys go into `data/revoked-licenses.json` (`{"revoked": ["lic_..."]}`), a static file the
site fetches only when a key is present. If it cannot be fetched within two seconds the key keeps
working, so a paid feature does not stop offline. Publishing a revocation is a manual step:
`node scripts/licensing/revoke.mjs <licence id>`, then commit and deploy. Until then a refunded key
that is already in a buyer's browser keeps working.

## Turning it on, in order

1. **Make the key pair.** `node scripts/licensing/keygen.mjs /path/outside/the/repo/irisfiles-private.jwk`.
   It refuses to write inside the repo. Back the private key up; losing it means no new keys can be
   issued, and replacing it invalidates every key sold.
2. **Create the checkout.** Any hosted checkout with an https link works, for example a Stripe
   Payment Link for a one-time payment. Turn on Apple Pay and Google Pay there.
3. **Choose how the buyer gets the key.**
   - *By hand, no server:* after each sale run
     `node scripts/licensing/issue.mjs --key <private key> --ref "<order reference>"` and send the
     buyer the activation link it prints. Fine for the first sales.
   - *Automatic:* deploy the two functions in `handlers.mjs` as a separate small service (the
     way `mcp-app/` is separate). `handleClaim` is the checkout's success URL
     (`...?session_id={CHECKOUT_SESSION_ID}`): it reads the session from Stripe, and only if it is
     a paid purchase made through this product's Payment Link (`paymentLink`, the link's `plink_...`
     id), redirects to `https://irisfiles.com/#license=<key>`. A pass runs from the purchase time,
     so claiming again never extends it. `handleWebhook` receives `charge.refunded` and
     `charge.dispute.created` and records that payment's licence as revoked in `store`, which stops
     later claims; run `revoke.mjs` with the ids from `store.revokedIds()` to publish them to
     browsers. The service needs three secrets as environment variables (Stripe secret key, webhook
     signing secret, the private JWK) and a durable `store` with the four methods `memoryStore()`
     shows. The host must pass the **raw** request body to `handleWebhook`.
4. **Fill `js/pro-config.js`:** `priceLabel`, `refundNote`, `checkoutUrl`, `publicKeyJwk` (the
   public key printed in step 1). Leave `enabled: false` and run `npm test`.
5. **Do one real purchase and one real refund** with the switch on in a Vercel preview, before
   production. Nothing in this branch has been run against a real payment.
6. **Change the site's words, then set `enabled: true`.** `test/pro-switch.mjs` and
   `test/trust-claims.mjs` fail until: the landing FAQ no longer says there is no reason to charge,
   and `privacy.html` says a licence key is stored in the browser (under `iris-license`). Also
   update README's Support section.
7. **Run the browser suite** (`npm run test:e2e`), which includes `test/e2e/pro-tier.spec.mjs`.

## What is tested, and how

`npm test` runs everything below without a browser, a payment account or a network call.

| File | What would make it fail |
| --- | --- |
| `test/license.mjs` | accepting a forged, edited, expired or revoked key; shipping with the switch on or a private key in the config |
| `test/licensing-service.mjs` | accepting an unsigned or replayed webhook; applying one event twice; issuing a key for an unpaid, unknown, refunded or other-product checkout; extending a pass by claiming again; putting the key in a query string |
| `test/pro.mjs` | reading storage or the network while the switch is off; storing an invalid key; a paid key failing offline or waiting on a stalled network |
| `test/pro-ui.mjs` | an offer without price, refund terms or buy link; folder mode running without a key or overwriting, dropping or misreporting files |
| `test/folder-core.mjs` | overwriting an existing file, touching sources, hiding a failed file, a batch cap, losing folder structure, never finishing when folder access is withdrawn |
| `test/pro-switch.mjs` | any page statically loading paid-tier code; a committed private key or live payment secret |

`test/e2e/pro-tier.spec.mjs` and `test/e2e/result-moment.spec.mjs` cover the same in a real
browser. They were written without a browser to run them in, so their first run is still owed.

## Not built

- A database of buyers, accounts, or email delivery of keys. The claim redirect and the hand-issue
  tool cover delivery; a lost key is re-issued from the order reference.
- Team or self-hosted licences, an offline bundle with all engines vendored, ads, affiliates,
  analytics. Each is a separate decision with its own trade-off against the site's promises.
