// The result moment is the one thing every visitor sees after a conversion:
// a did-it-work question, then a support ask or a way to report the problem.
// These specs pin when it may appear and what it may store or send.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, QUIET_DAYS, parseState, shouldShow, recordAnswer,
  feedbackTarget, toolName,
} from '../js/result-moment-core.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 29);

test('a first user-started download shows the question', () => {
  assert.equal(shouldShow({ state: parseState(null), now: NOW, userInitiated: true, shownThisPage: false }), true);
});

test('a download no person started (an agent call) never shows it', () => {
  assert.equal(shouldShow({ state: parseState(null), now: NOW, userInitiated: false, shownThisPage: false }), false);
});

test('it shows at most once per page load', () => {
  assert.equal(shouldShow({ state: parseState(null), now: NOW, userInitiated: true, shownThisPage: true }), false);
});

test('after any answer it stays quiet for the quiet period, then may return', () => {
  for (const answer of ['yes', 'no', 'dismissed']) {
    const state = recordAnswer(parseState(null), answer, NOW);
    const ask = at => shouldShow({ state, now: at, userInitiated: true, shownThisPage: false });
    assert.equal(ask(NOW + DAY), false, `${answer}: next day`);
    assert.equal(ask(NOW + (QUIET_DAYS - 1) * DAY), false, `${answer}: last quiet day`);
    assert.equal(ask(NOW + QUIET_DAYS * DAY + 1), true, `${answer}: after the quiet period`);
  }
});

test('stored state holds an answer and a time, nothing about the file or page', () => {
  const state = recordAnswer(parseState(null), 'yes', NOW);
  assert.deepEqual(Object.keys(state).sort(), ['answer', 'at']);
  assert.deepEqual(parseState(JSON.stringify(state)), state);
});

test('damaged or foreign stored values are treated as no state', () => {
  for (const raw of ['', 'not json', '{"answer":"maybe","at":1}', '{"answer":"yes","at":"soon"}', '[]', 'null']) {
    assert.deepEqual(parseState(raw), { answer: null, at: null }, raw);
  }
});

test('an unknown answer is rejected instead of stored', () => {
  assert.throws(() => recordAnswer(parseState(null), 'maybe', NOW));
});

test('the storage key is stable, since the privacy page names it', () => {
  assert.equal(STORAGE_KEY, 'iris-result-moment');
});

test('feedback goes by mail when the owner set an address', () => {
  const target = feedbackTarget({ contactEmail: 'help@example.org', sourceUrl: 'https://github.com/o/r' }, 'HEIC to JPG');
  const url = new URL(target.href);
  assert.equal(url.protocol, 'mailto:');
  assert.equal(url.pathname, 'help@example.org');
  assert.match(decodeURIComponent(url.search), /HEIC to JPG/);
  assert.equal(target.kind, 'mail');
});

test('feedback falls back to a prefilled issue on the public repo', () => {
  const target = feedbackTarget({ contactEmail: '', sourceUrl: 'https://github.com/o/r' }, 'Merge PDF');
  const url = new URL(target.href);
  assert.equal(url.origin + url.pathname, 'https://github.com/o/r/issues/new');
  assert.match(url.searchParams.get('title'), /Merge PDF/);
  assert.equal(target.kind, 'issue');
});

test('with neither address nor repo there is no feedback link', () => {
  assert.equal(feedbackTarget({ contactEmail: '', sourceUrl: '' }, 'Merge PDF'), null);
});

test('a prefilled report names the tool only: no file name, no browser details', () => {
  for (const site of [{ contactEmail: 'a@b.co', sourceUrl: '' }, { contactEmail: '', sourceUrl: 'https://github.com/o/r' }]) {
    const href = decodeURIComponent(feedbackTarget(site, 'PNG to JPG').href);
    assert.doesNotMatch(href, /Mozilla|userAgent|\.png|\.jpg/i);
  }
});

test('the tool name comes from the page path', () => {
  assert.equal(toolName('/heic-to-jpg'), 'HEIC to JPG');
  assert.equal(toolName('/merge-pdf/'), 'Merge PDF');
  assert.equal(toolName('/mp4-to-mp3.html'), 'MP4 to MP3');
  assert.equal(toolName('/'), 'Home page');
  assert.equal(toolName('/background-remover'), 'Background remover');
});
