// The paid tier as a visitor meets it once it is switched on: the offer panel,
// key activation, and folder mode on a converter page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openProPanel, activateFromUrl } from '../js/pro-ui.js';
import { initFolderMode } from '../js/folder-mode.js';
import { LICENSE_STORAGE_KEY } from '../js/pro.js';
import { generateKeyPair, signLicense } from '../scripts/licensing/license-sign.mjs';
import { fakePage, fakeStorage } from './helpers/fake-dom.mjs';
import { FakeDirHandle } from './helpers/fake-fs.mjs';

const NOW = Date.UTC(2026, 11, 29) / 1000;
const keys = await generateKeyPair();
const LIVE = {
  enabled: true, productName: 'IrisFiles Pro', priceLabel: '$19 once', refundNote: 'Refund within 14 days, no questions.',
  checkoutUrl: 'https://buy.example/x', publicKeyJwk: keys.publicJwk, revocationUrl: '/data/revoked-licenses.json',
};
const token = await signLicense({ id: 'lic_1', plan: 'pro', iat: NOW }, keys.privateJwk);
// Each handler disables its button for as long as it runs, so "enabled again"
// is the signal that the click has been fully handled.
async function finished(button) {
  const deadline = Date.now() + 5000;
  while (button.disabled) {
    if (Date.now() > deadline) throw new Error('handler did not finish');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
}

function setup(over = {}) {
  const page = fakePage();
  const replaced = [];
  const env = {
    document: page.document, cfg: LIVE, storage: fakeStorage(), now: () => NOW,
    fetchImpl: async () => ({ ok: true, json: async () => ({ revoked: [] }) }),
    location: { hash: '', pathname: '/heic-to-jpg', search: '' },
    history: { replaceState: (_s, _t, url) => replaced.push(url) },
    ...over,
  };
  return { ...page, env, replaced };
}
const proPanel = page => page.document.getElementById('pro-panel');

test('the offer shows what is sold, the price, the refund terms and one buy link', () => {
  const page = setup();
  openProPanel(page.env);
  const text = proPanel(page).textContent;
  assert.match(text, /IrisFiles Pro/);
  assert.match(text, /\$19 once/);
  assert.match(text, /Refund within 14 days, no questions\./);
  assert.match(text, /whole folder/i);
  const links = proPanel(page).querySelectorAll('a');
  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'https://buy.example/x');
  assert.match(links[0].textContent, /\$19 once/);
});

test('the offer states the free tools stay free and names where folder mode works', () => {
  const page = setup();
  openProPanel(page.env);
  assert.match(proPanel(page).textContent, /stays? free/i);
  assert.match(proPanel(page).textContent, /Chrome|Edge/);
});

test('opening the offer twice keeps one panel, and Close removes it', () => {
  const page = setup();
  openProPanel(page.env);
  openProPanel(page.env);
  assert.equal(page.document.querySelectorAll('#pro-panel').length, 1);
  proPanel(page).querySelector('[data-pro-close]').click();
  assert.equal(proPanel(page), null);
});

test('with the switch off the offer cannot be opened at all', () => {
  const page = setup({ cfg: { ...LIVE, enabled: false } });
  openProPanel(page.env);
  assert.equal(proPanel(page), null);
});

test('pasting a valid key activates Pro and says so', async () => {
  const page = setup();
  openProPanel(page.env);
  proPanel(page).querySelector('#pro-key').value = `  ${token}  `;
  proPanel(page).querySelector('[data-pro-activate]').click();
  await finished(proPanel(page).querySelector('[data-pro-activate]'));
  assert.equal(page.env.storage.getItem(LICENSE_STORAGE_KEY), token);
  assert.match(proPanel(page).querySelector('#pro-key-status').textContent, /active/i);
});

test('pasting a wrong key says it is not valid and stores nothing', async () => {
  const page = setup();
  openProPanel(page.env);
  proPanel(page).querySelector('#pro-key').value = 'IRIS1.e30.AAAA';
  proPanel(page).querySelector('[data-pro-activate]').click();
  await finished(proPanel(page).querySelector('[data-pro-activate]'));
  assert.equal(page.env.storage.getItem(LICENSE_STORAGE_KEY), null);
  assert.match(proPanel(page).querySelector('#pro-key-status').textContent, /not valid/i);
});

test('returning from checkout with a key in the fragment activates it and cleans the address bar', async () => {
  const page = setup();
  page.env.location = { hash: `#license=${token}`, pathname: '/', search: '' };
  const result = await activateFromUrl(page.env);
  assert.equal(result.valid, true);
  assert.equal(page.env.storage.getItem(LICENSE_STORAGE_KEY), token);
  assert.deepEqual(page.replaced, ['/']);
  assert.match(page.document.getElementById('pro-activation').textContent, /IrisFiles Pro is active in this browser/);
});

test('a bad key in the fragment is reported, not stored, and still removed from the address bar', async () => {
  const page = setup();
  page.env.location = { hash: '#license=IRIS1.e30.AAAA', pathname: '/', search: '' };
  const result = await activateFromUrl(page.env);
  assert.equal(result.valid, false);
  assert.equal(page.env.storage.getItem(LICENSE_STORAGE_KEY), null);
  assert.deepEqual(page.replaced, ['/']);
  assert.match(page.document.getElementById('pro-activation').textContent, /not valid/i);
});

test('an ordinary page load with no key in the address changes nothing', async () => {
  const page = setup();
  page.env.location = { hash: '#faq', pathname: '/', search: '' };
  assert.equal(await activateFromUrl(page.env), null);
  assert.equal(page.document.getElementById('pro-activation'), null);
  assert.deepEqual(page.replaced, []);
});

// --- folder mode on a converter page ---------------------------------------

function folderSetup({ licensed = true, pickers = true, source, dest, over = {} } = {}) {
  const page = setup(over);
  if (licensed) page.env.storage.setItem(LICENSE_STORAGE_KEY, token);
  const picked = [];
  const queue = [source || new FakeDirHandle('Photos', { 'a.heic': 'A', sub: { 'b.heic': 'B' }, 'c.txt': 'C' }), dest || new FakeDirHandle('Out')];
  const env = {
    ...page.env,
    pickDirectory: pickers ? async options => { picked.push(options.mode); return queue[picked.length - 1]; } : null,
  };
  initFolderMode({
    env, acceptList: ['.heic', '.heif', 'image/heic'], targetExt: 'jpg',
    convertOne: async file => { if (file.content === 'BAD') throw new Error('Could not decode'); return `jpg(${file.content})`; },
  });
  return { ...page, env, picked, dest: queue[1] };
}
const folderButton = page => page.document.getElementById('folder-mode-start');
const folderStatus = page => page.document.getElementById('folder-mode-status');

test('browsers without folder access get no folder button', () => {
  const page = folderSetup({ pickers: false });
  assert.equal(folderButton(page), null);
});

test('with the switch off there is no folder button either', () => {
  const page = folderSetup({ over: { cfg: { ...LIVE, enabled: false } } });
  assert.equal(folderButton(page), null);
});

test('without a key the button opens the offer and no folder is asked for', async () => {
  const page = folderSetup({ licensed: false });
  folderButton(page).click();
  await finished(folderButton(page));
  assert.notEqual(proPanel(page), null);
  assert.deepEqual(page.picked, []);
});

test('with a key it asks for a source (read) and a destination (write), converts, and reports the count', async () => {
  const page = folderSetup();
  folderButton(page).click();
  await finished(folderButton(page));
  assert.deepEqual(page.picked, ['read', 'readwrite']);
  assert.deepEqual(page.dest.listing(), { 'a.jpg': 'jpg(A)', 'sub/b.jpg': 'jpg(B)' });
  assert.match(folderStatus(page).textContent, /Converted 2 of 2 files into "Out"/);
  assert.match(folderStatus(page).textContent, /1 other file skipped/);
  assert.equal(folderButton(page).disabled, false);
  assert.equal(page.document.getElementById('folder-mode-stop').style.display, 'none', 'Stop is hidden again after the run');
});

test('the Stop button is hidden by display, which the site\'s .btn rule cannot override, until a run starts', () => {
  const page = folderSetup();
  assert.equal(page.document.getElementById('folder-mode-stop').style.display, 'none');
});

test('files that fail are listed by path in the summary', async () => {
  const page = folderSetup({ source: new FakeDirHandle('Photos', { 'a.heic': 'A', 'bad.heic': 'BAD' }) });
  folderButton(page).click();
  await finished(folderButton(page));
  assert.match(folderStatus(page).textContent, /Converted 1 of 2 files/);
  assert.match(folderStatus(page).textContent, /1 file could not be converted/);
  assert.match(page.document.getElementById('folder-mode-failures').textContent, /bad\.heic: Could not decode/);
});

test('cancelling the folder picker is not an error', async () => {
  const page = folderSetup();
  page.env.pickDirectory = async () => { const err = new Error('The user aborted a request.'); err.name = 'AbortError'; throw err; };
  folderButton(page).click();
  await finished(folderButton(page));
  assert.equal(folderStatus(page).textContent, '');
  assert.equal(folderButton(page).disabled, false);
});

test('a folder with nothing to convert says so plainly', async () => {
  const page = folderSetup({ source: new FakeDirHandle('Docs', { 'a.txt': 'A' }) });
  folderButton(page).click();
  await finished(folderButton(page));
  assert.match(folderStatus(page).textContent, /No HEIC or HEIF files were found in "Docs"/);
});
