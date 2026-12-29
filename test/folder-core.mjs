// Folder mode converts a whole folder tree and writes the results to a folder
// the person picks. It is the paid feature, so "the paid result is correct" is
// tested here: nothing overwritten, nothing silently dropped, failures named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFiles, convertFolder, acceptByExtensions } from '../js/folder-core.js';
import { FakeDirHandle } from './helpers/fake-fs.mjs';

const heic = acceptByExtensions(['.heic', '.heif']);
const toJpg = async file => `jpg(${file.content})`;

function photos() {
  return new FakeDirHandle('Photos', {
    'a.heic': 'A', 'b.HEIC': 'B', 'notes.txt': 'N', '.DS_Store': 'junk',
    trip: { 'c.heif': 'C', 'd.png': 'D', day2: { 'e.heic': 'E' } },
    '.hidden': { 'f.heic': 'F' },
  });
}

test('it finds every matching file in the tree, whatever the letter case', async () => {
  const { files, skipped } = await collectFiles(photos(), { accept: heic });
  assert.deepEqual(files.map(f => [...f.dirs, f.name].join('/')).sort(),
    ['a.heic', 'b.HEIC', 'trip/c.heif', 'trip/day2/e.heic']);
  assert.equal(skipped, 2, 'notes.txt and trip/d.png are counted, not hidden');
});

test('hidden files and hidden folders are left alone', async () => {
  const { files } = await collectFiles(photos(), { accept: heic });
  assert.equal(files.some(f => f.dirs.includes('.hidden') || f.name.startsWith('.')), false);
});

test('a folder of 800 files is taken whole: there is no 50-file cap here', async () => {
  const tree = Object.fromEntries(Array.from({ length: 800 }, (_, i) => [`img${i}.heic`, String(i)]));
  const dest = new FakeDirHandle('Out');
  const result = await convertFolder({ source: new FakeDirHandle('Big', tree), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.equal(result.converted, 800);
  assert.equal(Object.keys(dest.listing()).length, 800);
});

test('results keep the folder structure and take the new extension', async () => {
  const dest = new FakeDirHandle('Out');
  const result = await convertFolder({ source: photos(), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual(dest.listing(), {
    'a.jpg': 'jpg(A)', 'b.jpg': 'jpg(B)', 'trip/c.jpg': 'jpg(C)', 'trip/day2/e.jpg': 'jpg(E)',
  });
  assert.deepEqual([result.converted, result.failed.length, result.skipped, result.cancelled], [4, 0, 2, false]);
});

test('an existing file in the destination is never overwritten', async () => {
  const dest = new FakeDirHandle('Out', { 'a.jpg': 'precious', 'a (2).jpg': 'also precious' });
  await convertFolder({ source: new FakeDirHandle('In', { 'a.heic': 'A' }), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual(dest.listing(), { 'a.jpg': 'precious', 'a (2).jpg': 'also precious', 'a (3).jpg': 'jpg(A)' });
});

test('two sources that would land on one name both survive', async () => {
  const dest = new FakeDirHandle('Out');
  await convertFolder({ source: new FakeDirHandle('In', { 'a.heic': '1', 'a.heif': '2' }), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual(Object.keys(dest.listing()).sort(), ['a (2).jpg', 'a.jpg']);
  assert.deepEqual(Object.values(dest.listing()).sort(), ['jpg(1)', 'jpg(2)']);
});

test('converting into the source folder leaves the originals untouched', async () => {
  const folder = new FakeDirHandle('Same', { 'a.heic': 'A' });
  await convertFolder({ source: folder, dest: folder, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual(folder.listing(), { 'a.heic': 'A', 'a.jpg': 'jpg(A)' });
});

test('one bad file is reported by path and the rest still convert', async () => {
  const dest = new FakeDirHandle('Out');
  const convert = async file => { if (file.content === 'B') throw new Error('Could not decode'); return toJpg(file); };
  const result = await convertFolder({ source: photos(), dest, accept: heic, convert, targetExt: 'jpg' });
  assert.equal(result.converted, 3);
  assert.deepEqual(result.failed, [{ path: 'b.HEIC', error: 'Could not decode' }]);
  assert.equal('b.jpg' in dest.listing(), false, 'a failed file leaves no empty output behind');
});

test('a file that cannot be read is a named failure, not a crash', async () => {
  const source = new FakeDirHandle('In', { 'a.heic': 'A', 'b.heic': 'B' });
  source.unreadable.add('a.heic');
  const result = await convertFolder({ source, dest: new FakeDirHandle('Out'), accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual([result.converted, result.failed.map(f => f.path)], [1, ['a.heic']]);
});

test('a write that fails is a named failure and the next file still goes', async () => {
  const dest = new FakeDirHandle('Out');
  dest.unwritable.add('a.jpg');
  const result = await convertFolder({ source: new FakeDirHandle('In', { 'a.heic': 'A', 'b.heic': 'B' }), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual([result.converted, result.failed.map(f => f.path)], [1, ['a.heic']]);
  assert.equal(dest.listing()['b.jpg'], 'jpg(B)');
});

test('stopping part-way keeps what is done and says it stopped', async () => {
  const controller = new AbortController();
  const dest = new FakeDirHandle('Out');
  let n = 0;
  const convert = async file => { if (++n === 2) controller.abort(); return toJpg(file); };
  const result = await convertFolder({ source: photos(), dest, accept: heic, convert, targetExt: 'jpg', signal: controller.signal });
  assert.equal(result.cancelled, true);
  assert.equal(result.converted, 2);
  assert.equal(Object.keys(dest.listing()).length, 2);
});

test('progress reports every file once, with the running totals', async () => {
  const seen = [];
  await convertFolder({
    source: photos(), dest: new FakeDirHandle('Out'), accept: heic, convert: toJpg, targetExt: 'jpg',
    onProgress: p => seen.push([p.done, p.total, p.failed]),
  });
  assert.deepEqual(seen, [[1, 4, 0], [2, 4, 0], [3, 4, 0], [4, 4, 0]]);
});

test('an empty or non-matching folder converts nothing and says so', async () => {
  const result = await convertFolder({ source: new FakeDirHandle('In', { 'a.txt': 'A' }), dest: new FakeDirHandle('Out'), accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.deepEqual([result.converted, result.total, result.skipped], [0, 0, 1]);
});

test('the extension filter comes from the page\'s own accept list and ignores mime entries', () => {
  const accept = acceptByExtensions('.heic,.heif,image/heic,image/heif'.split(','));
  assert.equal(accept('IMG_1.HEIC'), true);
  assert.equal(accept('heic'), false);
  assert.equal(accept('photo.jpg'), false);
});

test('a converter may name the extension per file, as Compress does when it keeps each format', async () => {
  const dest = new FakeDirHandle('Out');
  const convert = async file => ({ data: `small(${file.content})`, ext: file.name.split('.').pop().toLowerCase() });
  const any = acceptByExtensions(['.png', '.jpg']);
  await convertFolder({ source: new FakeDirHandle('In', { 'a.PNG': 'A', 'b.jpg': 'B' }), dest, accept: any, convert, targetExt: '' });
  assert.deepEqual(dest.listing(), { 'a.png': 'small(A)', 'b.jpg': 'small(B)' });
});

test('if access to the destination is withdrawn mid-run, every file fails by name and the run ends', async () => {
  const dest = new FakeDirHandle('Out');
  let n = 0;
  const convert = async file => { if (++n === 2) dest.accessRevoked = true; return toJpg(file); };
  const run = convertFolder({ source: photos(), dest, accept: heic, convert, targetExt: 'jpg' });
  const result = await Promise.race([run, new Promise((_r, reject) => setTimeout(() => reject(new Error('convertFolder never finished')), 2000))]);
  assert.equal(result.converted, 1);
  assert.equal(result.failed.length, 3);
  assert.match(result.failed[0].error, /withdrawn/);
});

test('a folder that has the name a result needs does not stop that file', async () => {
  const dest = new FakeDirHandle('Out', { 'a.jpg': { 'inner.txt': 'x' } });
  const result = await convertFolder({ source: new FakeDirHandle('In', { 'a.heic': 'A' }), dest, accept: heic, convert: toJpg, targetExt: 'jpg' });
  assert.equal(result.converted, 1);
  assert.equal(dest.listing()['a (2).jpg'], 'jpg(A)');
});
