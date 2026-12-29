#!/usr/bin/env node
/**
 * Make the signing key pair for IrisFiles licence keys. Run once.
 *
 *   node scripts/licensing/keygen.mjs /path/outside/the/repo/irisfiles-private.jwk
 *
 * Writes the PRIVATE key to the path given and prints the PUBLIC key, which is
 * the value for `publicKeyJwk` in js/pro-config.js. The private key signs every
 * licence: anyone who has it can mint keys. It must never be committed, and
 * this script refuses to write it inside the repository.
 */
import { writeFileSync, existsSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPair } from './license-sign.mjs';

const REPO = resolve(fileURLToPath(import.meta.url), '..', '..', '..');

export function insideRepo(target, repo = REPO) {
  const rel = relative(repo, resolve(target));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) {
    console.error('Usage: node scripts/licensing/keygen.mjs <path for the private key, outside the repo>');
    process.exit(2);
  }
  if (insideRepo(out)) {
    console.error('Refusing to write the private key inside the repository. Everything in this repo is public, and most of it is served by the live site.');
    process.exit(2);
  }
  if (existsSync(out)) {
    console.error(`${out} already exists. Replacing the key would invalidate every licence sold so far, so this script will not overwrite it.`);
    process.exit(2);
  }
  const { publicJwk, privateJwk } = await generateKeyPair();
  writeFileSync(out, `${JSON.stringify(privateJwk)}\n`, { mode: 0o600 });
  console.log(`Private key written to ${resolve(out)} (keep it secret and backed up).`);
  console.log('\nPublic key for publicKeyJwk in js/pro-config.js:\n');
  console.log(JSON.stringify(publicJwk));
}
