// The paid tier in a real browser, switched on for the test only by serving a
// test copy of js/pro-config.js with a key pair made here. No checkout, no
// payment provider and no network beyond the local server is involved.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture } from './helpers.mjs';
import { generateKeyPair, signLicense } from '../../scripts/licensing/license-sign.mjs';

let keys;
let token;

test.beforeAll(async () => {
  keys = await generateKeyPair();
  token = await signLicense({ id: 'lic_e2e', plan: 'pro', iat: Math.floor(Date.now() / 1000) }, keys.privateJwk);
});

async function switchOn(page) {
  const config = {
    enabled: true, productName: 'IrisFiles Pro', priceLabel: '$19 once (test)',
    refundNote: 'Test refund terms.', checkoutUrl: 'https://checkout.invalid/test',
    publicKeyJwk: keys.publicJwk, revocationUrl: '/data/revoked-licenses.json',
  };
  const real = await readFile(new URL('../../js/pro-config.js', import.meta.url), 'utf8');
  const body = real.replace(/export const PRO = \{[\s\S]*?\n\};/, `export const PRO = ${JSON.stringify(config)};`);
  if (body === real) throw new Error('could not rewrite pro-config.js for the test');
  await page.route('**/js/pro-config.js', route => route.fulfill({ contentType: 'text/javascript', body }));
}

// Folder pickers cannot be driven by automation, so the test hands the page two
// real directory handles from the browser's private file system instead.
async function stubPickers(page, files) {
  await page.evaluate(async (items) => {
    const root = await navigator.storage.getDirectory();
    for (const name of ['iris-src', 'iris-out']) await root.removeEntry(name, { recursive: true }).catch(() => {});
    const src = await root.getDirectoryHandle('iris-src', { create: true });
    const out = await root.getDirectoryHandle('iris-out', { create: true });
    for (const item of items) {
      let dir = src;
      const parts = item.path.split('/');
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
      const handle = await dir.getFileHandle(parts.at(-1), { create: true });
      const writable = await handle.createWritable();
      await writable.write(new Uint8Array(item.bytes));
      await writable.close();
    }
    const queue = [src, out];
    window.showDirectoryPicker = async () => queue.shift();
  }, files);
}

async function listOutput(page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const out = await root.getDirectoryHandle('iris-out');
    const found = {};
    async function walk(dir, prefix) {
      for await (const entry of dir.values()) {
        if (entry.kind === 'directory') await walk(entry, `${prefix}${entry.name}/`);
        else {
          const bytes = new Uint8Array(await (await entry.getFile()).arrayBuffer());
          found[`${prefix}${entry.name}`] = Array.from(bytes.slice(0, 3));
        }
      }
    }
    await walk(out, '');
    return found;
  });
}

test.describe('Paid tier, switched on for the test', () => {
  test('without a key, the folder button opens the offer with price and refund terms', async ({ page }) => {
    await switchOn(page);
    await page.goto('/png-to-jpg');
    await expect(page.locator('#folder-mode-stop')).toBeHidden();
    await page.locator('#folder-mode-start').click();
    const panel = page.locator('#pro-panel');
    await expect(panel).toContainText('$19 once (test)');
    await expect(panel).toContainText('Test refund terms.');
    await expect(panel.locator('a[href="https://checkout.invalid/test"]')).toBeVisible();
  });

  test('a key from the checkout redirect is activated and removed from the address bar', async ({ page }) => {
    await switchOn(page);
    await page.goto(`/#license=${token}`);
    await expect(page.locator('#pro-activation')).toContainText('IrisFiles Pro is active in this browser');
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => localStorage.getItem('iris-license'))).toBe(token);
  });

  test('a forged key is refused', async ({ page }) => {
    await switchOn(page);
    const other = await generateKeyPair();
    const forged = await signLicense({ id: 'lic_forged', plan: 'pro', iat: 1 }, other.privateJwk);
    await page.goto(`/#license=${forged}`);
    await expect(page.locator('#pro-activation')).toContainText('not valid');
    expect(await page.evaluate(() => localStorage.getItem('iris-license'))).toBeNull();
  });

  test('with a key, folder mode converts a folder tree to real JPG files and names the one that failed', async ({ page }) => {
    await switchOn(page);
    await page.goto('/png-to-jpg');
    await page.evaluate(key => localStorage.setItem('iris-license', key), token);
    await page.reload();
    const png = Array.from(await readFile(fixture('sample.png')));
    await stubPickers(page, [
      { path: 'a.png', bytes: png },
      { path: 'trip/b.png', bytes: png },
      { path: 'broken.png', bytes: [1, 2, 3, 4] },
      { path: 'notes.txt', bytes: [104, 105] },
    ]);
    await page.locator('#folder-mode-start').click();
    await expect(page.locator('#folder-mode-status')).toContainText('Converted 2 of 3 files into "iris-out"', { timeout: 20000 });
    await expect(page.locator('#folder-mode-status')).toContainText('1 other file skipped');
    await expect(page.locator('#folder-mode-failures')).toContainText('broken.png');
    const output = await listOutput(page);
    expect(Object.keys(output).sort()).toEqual(['a.jpg', 'trip/b.jpg']);
    for (const magic of Object.values(output)) expect(magic).toEqual([0xff, 0xd8, 0xff]);
  });
});
