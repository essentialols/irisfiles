/**
 * IrisFiles - folder mode, the page controls. The paid feature.
 *
 * Loaded by ui.js only when the paid tier is live. Adds one button to an image
 * converter page. With a working licence key it asks for a source folder and a
 * destination folder and runs folder-core.js; without one it opens the offer.
 * Needs the File System Access API, so browsers without it get no button.
 */
import { proIsLive } from './pro-config.js';
import { proStatus } from './pro.js';
import { openProPanel, browserEnv as proBrowserEnv } from './pro-ui.js';
import { convertFolder, acceptByExtensions } from './folder-core.js';

const MAX_LISTED_FAILURES = 20;

function browserEnv() {
  const g = globalThis;
  return {
    ...proBrowserEnv(),
    pickDirectory: typeof g.showDirectoryPicker === 'function' ? options => g.showDirectoryPicker(options) : null,
  };
}

function make(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function formatNames(acceptList) {
  const names = acceptList.filter(item => item.startsWith('.')).map(item => item.slice(1).toUpperCase());
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] || 'matching';
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summarise(result, destName, sourceName, formats) {
  if (result.total === 0) return `No ${formats} files were found in "${sourceName}".`;
  let text = `${result.cancelled ? 'Stopped. ' : ''}Converted ${result.converted} of ${plural(result.total, 'file')} into "${destName}".`;
  if (result.skipped) text += ` ${plural(result.skipped, 'other file')} skipped.`;
  if (result.failed.length) text += ` ${plural(result.failed.length, 'file')} could not be converted:`;
  return text;
}

/**
 * @param {object} options
 * @param options.convertOne  async (File) => Blob, the page's own converter
 * @param options.acceptList  the page's accept list, e.g. ['.heic', '.heif', 'image/heic']
 * @param options.targetExt   extension of the results
 */
export function initFolderMode({ convertOne, acceptList, targetExt, env = browserEnv() }) {
  if (!proIsLive(env.cfg) || !env.pickDirectory) return null;
  const document = env.document;
  if (document.getElementById('folder-mode')) return null;

  const box = make(document, 'div', 'folder-mode');
  box.id = 'folder-mode';
  box.style.margin = '0.75rem 0';
  const start = make(document, 'button', 'btn btn--secondary', `Convert a whole folder (${env.cfg.productName})`);
  start.id = 'folder-mode-start';
  start.type = 'button';
  const stop = make(document, 'button', 'btn btn--secondary', 'Stop');
  stop.id = 'folder-mode-stop';
  stop.type = 'button';
  // display, not [hidden]: the site's .btn rule sets display and would win.
  stop.style.display = 'none';
  const status = make(document, 'p', 'folder-mode__status');
  status.id = 'folder-mode-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const failures = make(document, 'ul', 'folder-mode__failures');
  failures.id = 'folder-mode-failures';
  box.append(start, stop, status, failures);

  const anchor = document.querySelector('#drop-zone');
  if (anchor) anchor.insertAdjacentElement('afterend', box);
  else (document.querySelector('main') || document.body).appendChild(box);

  let controller = null;
  stop.addEventListener('click', () => controller?.abort());

  start.addEventListener('click', async () => {
    start.disabled = true;
    status.textContent = '';
    failures.textContent = '';
    try {
      const licence = await proStatus(env);
      if (!licence.active) { openProPanel(env); return; }

      const source = await env.pickDirectory({ id: 'iris-folder-source', mode: 'read' });
      const dest = await env.pickDirectory({ id: 'iris-folder-dest', mode: 'readwrite' });
      controller = new AbortController();
      stop.style.display = '';
      const result = await convertFolder({
        source, dest, targetExt,
        accept: acceptByExtensions(acceptList),
        convert: convertOne,
        signal: controller.signal,
        onProgress: p => { status.textContent = `Converting ${p.done} of ${p.total}…`; },
      });
      status.textContent = summarise(result, dest.name, source.name, formatNames(acceptList));
      for (const failure of result.failed.slice(0, MAX_LISTED_FAILURES)) {
        failures.append(make(document, 'li', '', `${failure.path}: ${failure.error}`));
      }
      if (result.failed.length > MAX_LISTED_FAILURES) {
        failures.append(make(document, 'li', '', `and ${result.failed.length - MAX_LISTED_FAILURES} more`));
      }
    } catch (err) {
      // Closing a folder picker is a choice, not a failure.
      if (err?.name !== 'AbortError') {
        status.textContent = `Folder mode stopped: ${err?.message || 'the folder could not be read or written'}. Nothing was changed in the source folder.`;
      }
    } finally {
      controller = null;
      stop.style.display = 'none';
      start.disabled = false;
    }
  });
  return box;
}
