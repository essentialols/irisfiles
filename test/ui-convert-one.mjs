// convertOne() is the image converter's single-file path, shared by the page
// queue and by folder mode. These cover the parts that need no canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configure, convertOne, wrongFormatMessage } from '../js/ui.js';

const fixture = name => {
  const bytes = readFileSync(join(import.meta.dirname, 'fixtures', name));
  return new File([bytes], name);
};

test('a wrong file type is explained in plain words, naming both formats', async () => {
  configure({ sourceFormats: ['image/heic', 'image/heif'], targetMime: 'image/jpeg', targetExt: 'jpg', mode: 'convert' });
  await assert.rejects(convertOne(fixture('sample.png'), 0.9), err => {
    assert.equal(err.message, 'This is a PNG file, and this page converts HEIC. Use the links above to convert it.');
    return true;
  });
});

test('the message never shows a mime type to the visitor', () => {
  for (const [got, accepted] of [['image/jpeg', ['image/png']], ['image/svg+xml', ['image/x-icon']], ['image/tiff', ['image/heic', 'image/heif']]]) {
    assert.doesNotMatch(wrongFormatMessage(got, accepted), /image\//);
  }
  assert.equal(wrongFormatMessage('image/jpeg', ['image/png']),
    'This is a JPG file, and this page converts PNG. Use the links above to convert it.');
  assert.equal(wrongFormatMessage('image/png', ['image/bmp', 'image/gif']),
    'This is a PNG file, and this page converts BMP or GIF. Use the links above to convert it.');
});

test('a file that is no image at all keeps its own message', async () => {
  configure({ sourceFormats: ['image/png'], targetMime: 'image/jpeg', targetExt: 'jpg', mode: 'convert' });
  await assert.rejects(convertOne(new File(['plain text'], 'notes.txt'), 0.9), /Unrecognized image format/);
});
