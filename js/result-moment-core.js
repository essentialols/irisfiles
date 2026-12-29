/**
 * IrisFiles - result moment, the rules.
 *
 * After a person saves a converted file, the page asks once whether it did the
 * job. "Yes" leads to the support link, "Not quite" to a way to say what went
 * wrong. This module decides when the question may appear and what a report may
 * carry. It has no DOM access, so the rules run under node:test.
 *
 * Privacy contract (privacy.html states it, test/trust-claims.mjs checks it):
 * the only thing stored is the answer and when it was given, under STORAGE_KEY.
 * Nothing is sent anywhere unless the person follows a link themselves.
 */

export const STORAGE_KEY = 'iris-result-moment';
export const QUIET_DAYS = 30;

const DAY_MS = 86_400_000;
const ANSWERS = new Set(['yes', 'no', 'dismissed']);
const EMPTY = Object.freeze({ answer: null, at: null });

export function parseState(raw) {
  if (!raw) return { ...EMPTY };
  try {
    const value = JSON.parse(raw);
    if (value && ANSWERS.has(value.answer) && Number.isFinite(value.at)) {
      return { answer: value.answer, at: value.at };
    }
  } catch { /* fall through */ }
  return { ...EMPTY };
}

export function recordAnswer(_state, answer, now) {
  if (!ANSWERS.has(answer)) throw new Error(`Unknown answer: ${answer}`);
  return { answer, at: now };
}

/**
 * userInitiated: the download followed a real click. Downloads an in-browser
 * agent triggers through WebMCP are not a person to ask.
 */
export function shouldShow({ state, now, userInitiated, shownThisPage }) {
  if (!userInitiated || shownThisPage) return false;
  if (state.at === null) return true;
  return now - state.at > QUIET_DAYS * DAY_MS;
}

const UPPER = new Set([
  'heic', 'jpg', 'png', 'webp', 'pdf', 'gif', 'bmp', 'avif', 'tiff', 'ico', 'svg',
  'mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac',
  'epub', 'rtf', 'docx', 'mobi', 'html', 'txt', 'ttf', 'otf', 'woff', 'zip', 'ocr', 'exif',
]);

export function toolName(pathname) {
  const slug = String(pathname || '/').replace(/\.html$/, '').replace(/^\/+|\/+$/g, '');
  if (!slug || slug === 'index') return 'Home page';
  const words = slug.split('-').map(word => (UPPER.has(word) ? word.toUpperCase() : word));
  const first = words[0];
  if (first === first.toLowerCase()) words[0] = first.charAt(0).toUpperCase() + first.slice(1);
  return words.join(' ');
}

/**
 * Where "Not quite" leads. The report names the tool and nothing else: no file
 * name, no browser details. The person writes the rest and sends it themselves.
 */
export function feedbackTarget(site, tool) {
  const subject = `IrisFiles: ${tool} did not do the job`;
  const body = `Tool: ${tool}\n\nWhat I expected:\n\nWhat happened instead:\n`;
  if (site?.contactEmail) {
    const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return { kind: 'mail', href: `mailto:${site.contactEmail}?${query}` };
  }
  if (site?.sourceUrl) {
    const url = new URL(`${site.sourceUrl.replace(/\/+$/, '')}/issues/new`);
    url.searchParams.set('title', subject);
    url.searchParams.set('body', body);
    return { kind: 'issue', href: url.href };
  }
  return null;
}
