// Every tool saves its output through an <a download> click. The result moment
// hangs off that click, so a download path that forgets to call notifyDownload()
// is a tool where nobody is ever asked whether it worked. This reads the source
// and fails for any such path, including one added later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const JS = join(import.meta.dirname, '..', 'js');
const files = readdirSync(JS).filter(f => f.endsWith('.js') && !f.endsWith('.min.js'));

test('every place that sets a download filename also reports the download', () => {
  const sites = [];
  const missing = [];
  for (const file of files) {
    const lines = readFileSync(join(JS, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!/\.download\s*=/.test(line)) return;
      sites.push(`${file}:${i + 1}`);
      const after = lines.slice(i, i + 9).join('\n');
      if (!/notifyDownload\(\)/.test(after)) missing.push(`${file}:${i + 1}`);
    });
  }
  assert.ok(sites.length >= 5, `expected the known download paths, found ${sites.length}`);
  assert.deepEqual(missing, []);
});

test('the shared download helper reports only after the browser has the file', () => {
  const src = readFileSync(join(JS, 'converter.js'), 'utf8');
  const body = src.slice(src.indexOf('export function downloadBlob'), src.indexOf('export async function downloadAsZip'));
  assert.ok(body.indexOf('a.click()') !== -1 && body.indexOf('notifyDownload()') > body.indexOf('a.click()'));
});

test('modules that report a download import the reporter', () => {
  for (const file of files) {
    const src = readFileSync(join(JS, file), 'utf8');
    if (file === 'result-moment.js' || !/notifyDownload\(\)/.test(src)) continue;
    assert.match(src, /import \{[^}]*\bnotifyDownload\b[^}]*\} from '\.\/result-moment\.js'/, file);
  }
});
