// The did-it-work question in a real browser. The rules and the panel's logic
// are unit-tested in test/result-moment*.mjs; this checks it against the real
// page, the real download path and the production CSP.
import { test, expect } from '@playwright/test';
import { fixture } from './helpers.mjs';

async function convertAndDownload(page) {
  await page.goto('/png-to-jpg');
  await page.locator('#file-input').setInputFiles(fixture('sample.png'));
  await expect(page.locator('.btn-download')).toBeVisible({ timeout: 10000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.btn-download').click(),
  ]);
  return download;
}

test.describe('Result moment', () => {
  test('is absent before a download and appears once after one', async ({ page }) => {
    await page.goto('/png-to-jpg');
    await page.locator('#file-input').setInputFiles(fixture('sample.png'));
    await expect(page.locator('.btn-download')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#result-moment')).toHaveCount(0);

    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.btn-download').click()]);
    expect(download.suggestedFilename()).toBe('sample.jpg');
    await expect(page.locator('#result-moment')).toContainText('Did this do the job?');

    await Promise.all([page.waitForEvent('download'), page.locator('.btn-download').click()]);
    await expect(page.locator('#result-moment')).toHaveCount(1);
  });

  test('"Yes" shows the support link and is remembered across a reload', async ({ page }) => {
    await convertAndDownload(page);
    await page.locator('#result-moment [data-answer="yes"]').click();
    await expect(page.locator('#result-moment a[href="https://ko-fi.com/irisfiles"]')).toBeVisible();
    await expect(page.locator('#result-moment')).not.toContainText('Pro');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('iris-result-moment')));
    expect(stored.answer).toBe('yes');

    await convertAndDownload(page);
    await page.waitForTimeout(1000);
    await expect(page.locator('#result-moment')).toHaveCount(0);
  });

  test('"Not quite" links to a prefilled report that names the tool and nothing else', async ({ page }) => {
    await convertAndDownload(page);
    await page.locator('#result-moment [data-answer="no"]').click();
    const href = await page.locator('#result-moment a').getAttribute('href');
    const url = new URL(href);
    expect(url.origin + url.pathname).toBe('https://github.com/essentialols/irisfiles/issues/new');
    expect(url.searchParams.get('title')).toContain('PNG to JPG');
    expect(href).not.toContain('sample');
  });

  test('makes no network request and breaks no CSP rule', async ({ page }) => {
    const violations = [];
    page.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) violations.push(msg.text()); });
    await convertAndDownload(page);
    await expect(page.locator('#result-moment')).toBeVisible();
    const external = [];
    page.on('request', req => { if (!req.url().startsWith(new URL(page.url()).origin) && !req.url().startsWith('blob:')) external.push(req.url()); });
    await page.locator('#result-moment [data-answer="yes"]').click();
    await page.waitForTimeout(500);
    expect(external).toEqual([]);
    expect(violations).toEqual([]);
  });

  test('with the paid tier off, no paid-tier script is ever requested', async ({ page }) => {
    const requested = [];
    page.on('request', req => requested.push(new URL(req.url()).pathname));
    await convertAndDownload(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    for (const paid of ['/js/pro.js', '/js/pro-ui.js', '/js/folder-mode.js', '/js/folder-core.js', '/js/license.js']) {
      expect(requested).not.toContain(paid);
    }
    await expect(page.locator('#folder-mode-start')).toHaveCount(0);
  });
});
