// The paid tier ships switched off. "Off" has to mean off: no page may load
// any paid-tier code, and turning it on must not leave the site's own promises
// (free forever, nothing stored, no reason to charge) contradicting it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PRO, proIsLive } from '../js/pro-config.js';

const ROOT = join(import.meta.dirname, '..');
const read = rel => readFileSync(join(ROOT, rel), 'utf8');
const PAID_MODULES = ['pro.js', 'pro-ui.js', 'folder-mode.js', 'folder-core.js', 'license.js'];

function staticImports(file) {
  const src = read(`js/${file}`);
  return [...src.matchAll(/^\s*import\s[^;]*?from\s+'\.\/([^']+)'/gm), ...src.matchAll(/^\s*import\s+'\.\/([^']+)'/gm)].map(m => m[1]);
}

function reachable(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file) || !existsSync(join(ROOT, 'js', file))) continue;
    seen.add(file);
    stack.push(...staticImports(file));
  }
  return seen;
}

const pages = readdirSync(ROOT).filter(f => f.endsWith('.html'));
const entries = new Set();
for (const page of pages) {
  for (const m of read(page).matchAll(/<script[^>]+src="\/?js\/([^"]+)"/g)) entries.add(m[1]);
}

test('the shipped switch is off and nothing is buyable', () => {
  assert.equal(PRO.enabled, false);
  assert.equal(proIsLive(), false);
});

test('no page loads paid-tier code through its static imports', () => {
  assert.ok(entries.size > 20, `expected the page entry scripts, found ${entries.size}`);
  const offenders = [];
  for (const entry of entries) {
    const graph = reachable(entry);
    for (const paid of PAID_MODULES) if (graph.has(paid)) offenders.push(`${entry} -> ${paid}`);
  }
  assert.deepEqual(offenders, []);
});

test('no page names a paid-tier script directly', () => {
  for (const page of pages) {
    for (const paid of PAID_MODULES) assert.equal(read(page).includes(`js/${paid}`), false, `${page} loads ${paid}`);
  }
});

test('every dynamic import of paid-tier code sits behind the live check or in paid-tier code itself', () => {
  const always = readdirSync(join(ROOT, 'js')).filter(f => f.endsWith('.js') && !f.endsWith('.min.js') && !PAID_MODULES.includes(f));
  const found = [];
  for (const file of always) {
    const lines = read(`js/${file}`).split('\n');
    lines.forEach((line, i) => {
      const m = line.match(/import\('\.\/([^']+)'\)/);
      if (!m || !PAID_MODULES.includes(m[1])) return;
      found.push(`${file}:${i + 1}`);
      const guarded = /proIsLive\(/.test(lines.slice(Math.max(0, i - 3), i + 1).join('\n'))
        || /openPro:/.test(line); // result-moment.js: only reachable from the offer, which is drawn behind proIsLive
      assert.ok(guarded, `${file}:${i + 1} imports ${m[1]} without checking proIsLive()`);
    });
  }
  assert.ok(found.length >= 2, `expected the gated imports in ui.js and landing-boot.js, found ${found.join(', ')}`);
});

test('the image converter offers folder mode only when the paid tier is live', () => {
  const ui = read('js/ui.js');
  assert.match(ui, /if \(proIsLive\(\)\) \{\s*import\('\.\/folder-mode\.js'\)/);
});

test('the landing page takes a key from the address only when the paid tier is live', () => {
  const landing = read('js/landing-boot.js');
  assert.match(landing, /if \(proIsLive\(\)\) \{\s*import\('\.\/pro-ui\.js'\)/);
});

test('the revocation list the browser fetches exists and is a list', () => {
  const list = JSON.parse(read(PRO.revocationUrl.replace(/^\//, '')));
  assert.ok(Array.isArray(list.revoked));
});

test('no private key or payment secret is committed', () => {
  const walk = dir => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(e =>
    (e.isDirectory() ? (['node_modules', '.git', 'wasm', 'fixtures'].includes(e.name) ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]));
  const hits = [];
  for (const file of walk('.')) {
    if (!/\.(js|mjs|json|md|html|sh|yml)$/.test(file)) continue;
    const src = read(file);
    if (/"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/.test(src)) hits.push(`${file}: EC private key`);
    if (/\b(sk|rk)_live_[A-Za-z0-9]{8,}/.test(src)) hits.push(`${file}: live Stripe key`);
    if (/\bwhsec_(?!test_)[A-Za-z0-9]{16,}/.test(src)) hits.push(`${file}: webhook secret`);
  }
  assert.deepEqual(hits, []);
});

// These only bite on the day the switch is turned on. They keep the site's
// words in step with what it then does.
test('if the paid tier is live, the pages no longer say there is no reason to charge, and privacy names the stored key', { skip: !PRO.enabled && 'switch is off' }, () => {
  assert.doesNotMatch(read('index.html'), /no reason to charge/);
  assert.match(read('privacy.html'), /licen[cs]e key/i);
});
