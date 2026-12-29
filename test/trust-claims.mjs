// What the site says about itself has to be checkable and true. Each test here
// ties a sentence on a page to the code or files it describes, so the sentence
// cannot drift again without a failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SITE } from '../js/site-config.js';
import { PRO } from '../js/pro-config.js';
import { STORAGE_KEY as RESULT_KEY } from '../js/result-moment-core.js';
import { LICENSE_STORAGE_KEY } from '../js/pro.js';

const ROOT = join(import.meta.dirname, '..');
const read = rel => readFileSync(join(ROOT, rel), 'utf8');
const pages = readdirSync(ROOT).filter(f => f.endsWith('.html'));
const NON_TOOLS = ['index.html', 'about.html', 'privacy.html', 'verify-local-file-conversion.html'];
const toolCount = pages.filter(p => !NON_TOOLS.includes(p)).length;
const text = html => html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('About states the real number of tools', () => {
  const m = text(read('about.html')).match(/IrisFiles currently has (\d+) tools/);
  assert.ok(m, 'About should state an exact tool count');
  assert.equal(Number(m[1]), toolCount);
});

test('About links to the source it says can be inspected, and to a way to report a problem', () => {
  const about = read('about.html');
  assert.ok(about.includes(`href="${SITE.sourceUrl}"`), 'source link');
  assert.ok(about.includes(`href="${SITE.sourceUrl}/issues"`), 'issue tracker link');
});

test('About credits the HEIC decoder to the same project as THIRD_PARTY.md', () => {
  const credited = read('THIRD_PARTY.md').match(/https:\/\/github\.com\/[\w-]+\/heic-to/)[0];
  assert.ok(read('about.html').includes(`href="${credited}"`));
});

test('the support link in the code is the one the pages show', () => {
  assert.ok(read('index.html').includes(`href="${SITE.supportUrl}"`));
});

test('the privacy page names every key the site keeps in localStorage', () => {
  const privacy = read('privacy.html');
  const keys = new Set([RESULT_KEY]);
  for (const file of readdirSync(join(ROOT, 'js')).filter(f => f.endsWith('.js') && !f.endsWith('.min.js'))) {
    for (const m of read(`js/${file}`).matchAll(/localStorage\.(?:get|set|remove)Item\('([^']+)'/g)) keys.add(m[1]);
  }
  assert.ok(keys.has('cf-quality'), 'the scan should find the quality setting');
  for (const key of keys) assert.ok(privacy.includes(`<code>${key}</code>`), `privacy.html does not mention ${key}`);
});

test('the privacy page does not describe paid-tier storage while the paid tier is off', { skip: PRO.enabled && 'switch is on' }, () => {
  assert.equal(read('privacy.html').includes(LICENSE_STORAGE_KEY), false);
});

test('the privacy page covers each kind of browser storage the code uses', () => {
  const js = readdirSync(join(ROOT, 'js')).filter(f => f.endsWith('.js') && !f.endsWith('.min.js')).map(f => read(`js/${f}`)).join('\n');
  const privacy = text(read('privacy.html'));
  if (/indexedDB\.open/.test(js)) assert.match(privacy, /IndexedDB/);
  if (/caches\.open/.test(js)) assert.match(privacy, /cache/i);
  if (/localStorage\./.test(js)) assert.match(privacy, /localStorage/);
  assert.equal(/document\.cookie/.test(js), false, 'the site sets no cookies');
  assert.match(privacy, /no cookies/i);
});

test('the privacy page no longer says IndexedDB is the only local storage', () => {
  assert.doesNotMatch(text(read('privacy.html')), /uses IndexedDB \(browser-local storage\) solely/);
});

test('no page carries invented social proof', () => {
  const banned = /trusted by|testimonial|users love|loved by|rated \d|\d+(?:,\d{3})+\+? (?:users|customers)|as seen (?:in|on)/i;
  for (const page of pages) assert.doesNotMatch(text(read(page)), banned, page);
});

test('the result panel promises nothing it cannot keep: the site still loads no analytics or third-party script host', () => {
  const csp = JSON.parse(read('vercel.json')).headers.find(h => h.source === '/(.*)').headers.find(h => h.key === 'Content-Security-Policy').value;
  const scriptSrc = csp.split(';').find(part => part.trim().startsWith('script-src'));
  assert.equal(scriptSrc.trim(), "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net");
  for (const page of pages) assert.doesNotMatch(read(page), /googletagmanager|google-analytics|plausible\.io|vercel-insights|_vercel\/insights|segment\.com|hotjar/i, page);
});

test('if the paid tier is live, the privacy page names the stored licence key', { skip: !PRO.enabled && 'switch is off' }, () => {
  assert.ok(read('privacy.html').includes(`<code>${LICENSE_STORAGE_KEY}</code>`));
});
