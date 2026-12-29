#!/usr/bin/env node
/**
 * Publish revoked licences: add ids to data/revoked-licenses.json, the static
 * list browsers read. The webhook records a refund in the service's store, but
 * a key already in a buyer's browser only stops working once its id is in this
 * file and the site is deployed.
 *
 *   node scripts/licensing/revoke.mjs lic_0123456789abcdef01234567 [more ids]
 *
 * Changes one file in the working tree. Committing and deploying it is up to
 * the owner.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIST = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'data', 'revoked-licenses.json');

export function addRevoked(list, ids) {
  if (!list || !Array.isArray(list.revoked)) throw new Error('The list file is not { "revoked": [...] }');
  const next = [...list.revoked];
  for (const id of ids) {
    if (!/^lic_[0-9a-f]{24}$/.test(String(id))) throw new Error(`Not a licence id: ${id}`);
    if (!next.includes(id)) next.push(id);
  }
  return { ...list, revoked: next };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const ids = process.argv.slice(2);
    if (ids.length === 0) throw new Error('Give at least one licence id');
    const next = addRevoked(JSON.parse(readFileSync(LIST, 'utf8')), ids);
    writeFileSync(LIST, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`data/revoked-licenses.json now lists ${next.revoked.length} revoked licence(s). Commit and deploy to publish.`);
  } catch (err) {
    console.error(err.message);
    console.error('Usage: node scripts/licensing/revoke.mjs <licence id> [more ids]');
    process.exit(2);
  }
}
