// The result moment as rendered. It runs on every tool page right after a
// download, so the first rule is that it can never break one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createResultMoment, notifyDownload } from '../js/result-moment.js';
import { STORAGE_KEY } from '../js/result-moment-core.js';
import { fakePage, fakeStorage } from './helpers/fake-dom.mjs';

const NOW = Date.UTC(2026, 11, 29);
const SITE = { contactEmail: '', sourceUrl: 'https://github.com/o/r', supportUrl: 'https://ko-fi.com/example' };
const OFF = { enabled: false };
const LIVE = {
  enabled: true, productName: 'IrisFiles Pro', priceLabel: '$19 once', refundNote: 'Refund within 14 days, no questions.',
  checkoutUrl: 'https://buy.example/x', publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
};

function setup(overrides = {}) {
  const page = fakePage();
  const storage = fakeStorage();
  const opened = [];
  const copied = [];
  const env = {
    document: page.document, storage, now: () => NOW, userInitiated: () => true,
    location: { origin: 'https://irisfiles.com', pathname: '/heic-to-jpg' },
    site: SITE, pro: OFF, defer: fn => fn(), openPro: () => opened.push('pro'),
    clipboard: { writeText: async text => { copied.push(text); } },
    ...overrides,
  };
  return { ...page, storage, env, opened, copied, moment: createResultMoment(env) };
}
const panel = page => page.document.getElementById('result-moment');
const button = (page, answer) => panel(page).querySelector(`[data-answer="${answer}"]`);

test('after a download the question appears below the batch actions, once', () => {
  const page = setup();
  page.moment.notify();
  page.moment.notify();
  assert.equal(page.document.querySelectorAll('#result-moment').length, 1);
  assert.equal(page.main.children.indexOf(panel(page)), page.main.children.indexOf(page.actions) + 1);
  assert.match(panel(page).textContent, /Did this do the job\?/);
});

test('nothing is stored until the person answers', () => {
  const page = setup();
  page.moment.notify();
  assert.deepEqual(page.storage.dump(), {});
});

test('"Yes" stores the answer and offers the support link, opened in a new tab', () => {
  const page = setup();
  page.moment.notify();
  button(page, 'yes').click();
  assert.equal(JSON.parse(page.storage.getItem(STORAGE_KEY)).answer, 'yes');
  const link = panel(page).querySelector('a');
  assert.equal(link.href, 'https://ko-fi.com/example');
  assert.equal(link.target, '_blank');
  assert.match(link.rel, /noopener/);
});

test('with the paid tier switched off, no price, product name or checkout link appears anywhere', () => {
  const page = setup();
  page.moment.notify();
  button(page, 'yes').click();
  assert.doesNotMatch(panel(page).textContent, /Pro|\$|folder/i);
  assert.equal(panel(page).querySelectorAll('a').some(a => /buy\./.test(a.href)), false);
});

test('with the paid tier live, "Yes" also shows the offer with its price and opens the Pro panel', () => {
  const page = setup({ pro: LIVE });
  page.moment.notify();
  button(page, 'yes').click();
  assert.match(panel(page).textContent, /IrisFiles Pro/);
  assert.match(panel(page).textContent, /\$19 once/);
  panel(page).querySelector('[data-open-pro]').click();
  assert.deepEqual(page.opened, ['pro']);
});

test('"Yes" offers a link to the tool, without anything about the file', async () => {
  const page = setup();
  page.moment.notify();
  button(page, 'yes').click();
  panel(page).querySelector('[data-copy-link]').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(page.copied, ['https://irisfiles.com/heic-to-jpg']);
});

test('"Not quite" stores the answer and links to a report that names the tool', () => {
  const page = setup();
  page.moment.notify();
  button(page, 'no').click();
  assert.equal(JSON.parse(page.storage.getItem(STORAGE_KEY)).answer, 'no');
  const href = panel(page).querySelector('a').href;
  assert.match(href, /^https:\/\/github\.com\/o\/r\/issues\/new\?/);
  assert.match(new URL(href).searchParams.get('title'), /HEIC to JPG/);
});

test('"Not quite" with an owner address set opens a mail instead', () => {
  const page = setup({ site: { ...SITE, contactEmail: 'help@example.org' } });
  page.moment.notify();
  button(page, 'no').click();
  assert.match(panel(page).querySelector('a').href, /^mailto:help@example\.org\?/);
});

test('"Dismiss" removes the panel and it stays away on the next visit', () => {
  const page = setup();
  page.moment.notify();
  button(page, 'dismissed').click();
  assert.equal(panel(page), null);
  const next = createResultMoment({ ...page.env, now: () => NOW + 86_400_000 });
  next.notify();
  assert.equal(panel(page), null);
});

test('a download an agent started shows nothing', () => {
  const page = setup({ userInitiated: () => false });
  page.moment.notify();
  assert.equal(panel(page), null);
});

test('storage that throws (private mode) does not stop the question or the answer', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const page = setup({ storage: broken });
  page.moment.notify();
  button(page, 'yes').click();
  assert.match(panel(page).textContent, /support/i);
});

test('on the GIF tools and the landing page it sits right under that page\'s own result area', () => {
  for (const id of ['gif-result', 'route-panel']) {
    const page = setup();
    page.actions.remove();
    page.list.remove();
    const result = page.main.appendChild(page.document.createElement('div'));
    result.id = id;
    const faq = page.main.appendChild(page.document.createElement('section'));
    faq.className = 'faq';
    page.moment.notify();
    assert.equal(page.main.children.indexOf(panel(page)), page.main.children.indexOf(result) + 1, id);
  }
});

test('with no result area at all it goes above the FAQ, not below it', () => {
  const page = setup();
  page.actions.remove();
  page.list.remove();
  const faq = page.main.appendChild(page.document.createElement('section'));
  faq.className = 'faq';
  page.moment.notify();
  assert.equal(page.main.children.indexOf(panel(page)), page.main.children.indexOf(faq) - 1);
});

test('a page without the usual anchors still gets the panel, at the end of main', () => {
  const page = setup();
  page.actions.remove();
  page.list.remove();
  page.moment.notify();
  assert.equal(page.main.children.at(-1), panel(page));
});

test('if rendering fails, the download path does not see an exception', () => {
  const page = setup();
  page.env.document.createElement = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => page.moment.notify());
});

test('if rendering fails later, in the deferred step, nothing is thrown there either', () => {
  const later = [];
  const page = setup({ defer: fn => later.push(fn) });
  page.moment.notify();
  page.env.document.createElement = () => { throw new Error('boom'); };
  assert.equal(later.length, 1);
  assert.doesNotThrow(() => later[0]());
});

test('outside a browser (no document at all) the shared entry point is a no-op', () => {
  assert.doesNotThrow(() => notifyDownload());
});
