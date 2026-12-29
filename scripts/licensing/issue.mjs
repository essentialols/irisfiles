#!/usr/bin/env node
/**
 * Sign one licence key by hand: for a sale made outside the checkout, a test
 * purchase, or a free key for someone.
 *
 *   node scripts/licensing/issue.mjs --key /path/irisfiles-private.jwk --ref "ko-fi order 123"
 *   node scripts/licensing/issue.mjs --key /path/irisfiles-private.jwk --ref "press key" --days 30
 *
 * --ref is any note that identifies the sale. The licence id is derived from
 * it, so issuing twice for the same ref gives the same licence id, and that id
 * is what goes into data/revoked-licenses.json if the sale is refunded.
 * Prints the licence id and the key. Nothing is sent anywhere.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signLicense, licenseIdFor } from './license-sign.mjs';

export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Bad argument: ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  if (!args.key || !args.ref) throw new Error('Both --key and --ref are required');
  if (args.days !== undefined && !(Number(args.days) > 0)) throw new Error('--days must be a positive number');
  return args;
}

export async function issue({ ref, days, privateJwk, now = Date.now() / 1000 }) {
  const iat = Math.floor(now);
  const payload = { id: licenseIdFor(ref), plan: 'pro', iat };
  if (days) payload.exp = iat + Math.round(Number(days) * 86400);
  return { id: payload.id, token: await signLicense(payload, privateJwk) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const privateJwk = JSON.parse(readFileSync(args.key, 'utf8'));
    const { id, token } = await issue({ ref: args.ref, days: args.days, privateJwk });
    console.log(`Licence id: ${id}`);
    console.log(`Licence key: ${token}`);
    console.log(`Link that activates it: https://irisfiles.com/#license=${token}`);
  } catch (err) {
    console.error(err.message);
    console.error('Usage: node scripts/licensing/issue.mjs --key <private key file> --ref <note identifying the sale> [--days <n>]');
    process.exit(2);
  }
}
