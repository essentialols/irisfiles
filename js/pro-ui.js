/**
 * IrisFiles - paid tier, the offer panel and key activation.
 *
 * Loaded only when the paid tier is live (pro-config.js). Shows what is sold,
 * the price and the refund terms before any click, links to the hosted
 * checkout, and takes a licence key either pasted in or handed back by the
 * checkout as `#license=...`.
 */
import { PRO, proIsLive } from './pro-config.js';
import { licenseFromHash } from './license.js';
import { activateLicense, pageMemory } from './pro.js';

const PANEL_ID = 'pro-panel';
const STYLE_ID = 'pro-style';
const CSS = `
.pro-panel,.pro-activation{margin:1rem 0;padding:1.25rem;border:1px solid var(--border,#dde5e0);border-radius:var(--radius,16px);background:var(--surface,#fff);box-shadow:var(--shadow,none);line-height:1.5}
.pro-panel h2{margin:0 0 .5rem;font-size:1.15rem}
.pro-panel p{margin:0 0 .6rem}
.pro-panel__muted{color:var(--text-muted,#66736c);font-size:.85rem}
.pro-panel__row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.75rem 0}
.pro-panel__row .btn{text-decoration:none}
.pro-panel input{flex:1 1 16rem;padding:.5rem .6rem;border:1px solid var(--border,#dde5e0);border-radius:8px;font:inherit}
`;

const REASONS = {
  expired: 'That key was a time-limited pass and it has ended.',
  revoked: 'That key belongs to a refunded purchase.',
};

export function browserEnv() {
  const g = globalThis;
  return {
    document: g.document,
    cfg: PRO,
    get storage() { return g.localStorage; },
    now: () => Date.now() / 1000,
    fetchImpl: (...args) => g.fetch(...args),
    memory: pageMemory,
    location: g.location,
    history: g.history,
  };
}

function make(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function ensureStyle(document) {
  if (document.getElementById(STYLE_ID)) return;
  const style = make(document, 'style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function mount(document, node) {
  const anchor = document.querySelector('#drop-zone') || document.querySelector('#smart-drop');
  if (anchor) anchor.insertAdjacentElement('afterend', node);
  else (document.querySelector('main') || document.body).appendChild(node);
}

function invalidText(reason) {
  return REASONS[reason] || 'That key is not valid. Check that you copied all of it.';
}

export function openProPanel(env = browserEnv()) {
  if (!proIsLive(env.cfg)) return null;
  const document = env.document;
  const existing = document.getElementById(PANEL_ID);
  if (existing) { existing.focus?.(); return existing; }
  ensureStyle(document);
  const { productName, priceLabel, refundNote, checkoutUrl } = env.cfg;

  const panel = make(document, 'section', 'pro-panel');
  panel.id = PANEL_ID;
  panel.setAttribute('aria-label', productName);
  panel.setAttribute('tabindex', '-1');

  panel.append(make(document, 'h2', '', `${productName}: convert a whole folder at once`));
  panel.append(make(document, 'p', '',
    'Pick a folder and IrisFiles converts every matching file in it, sub-folders included, and saves each result straight into a folder you choose. No 50-file batches, no ZIP to unpack, and your files still never leave your device.'));
  panel.append(make(document, 'p', '', `${priceLabel}. ${refundNote}`));
  panel.append(make(document, 'p', 'pro-panel__muted',
    'Every tool on this site stays free, as it is today. Folder mode needs Chrome or Edge on a computer, because other browsers cannot write to a folder.'));

  const buyRow = make(document, 'div', 'pro-panel__row');
  const buy = make(document, 'a', 'btn btn--primary', `Buy ${productName} · ${priceLabel}`);
  buy.href = checkoutUrl;
  buy.target = '_blank';
  buy.rel = 'noopener';
  buyRow.append(buy);
  const close = make(document, 'button', 'btn btn--secondary', 'Close');
  close.type = 'button';
  close.dataset.proClose = '1';
  close.addEventListener('click', () => panel.remove());
  buyRow.append(close);
  panel.append(buyRow);

  const label = make(document, 'label', 'pro-panel__muted', 'Already bought? Paste your licence key:');
  label.setAttribute('for', 'pro-key');
  panel.append(label);
  const keyRow = make(document, 'div', 'pro-panel__row');
  const input = make(document, 'input');
  input.id = 'pro-key';
  input.type = 'text';
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  const activate = make(document, 'button', 'btn btn--secondary', 'Activate');
  activate.type = 'button';
  activate.dataset.proActivate = '1';
  keyRow.append(input, activate);
  panel.append(keyRow);
  const status = make(document, 'p', 'pro-panel__muted');
  status.id = 'pro-key-status';
  status.setAttribute('role', 'status');
  panel.append(status);

  activate.addEventListener('click', async () => {
    activate.disabled = true;
    try {
      const result = await activateLicense(input.value, env);
      if (!result.valid) status.textContent = invalidText(result.reason);
      else if (!result.stored) status.textContent = `${productName} is active until you close this page, but this browser would not store the key. Keep the key to enter it again.`;
      else status.textContent = `${productName} is active in this browser.`;
    } catch {
      status.textContent = 'The key could not be checked. Reload the page and try again.';
    }
    activate.disabled = false;
  });

  mount(document, panel);
  panel.scrollIntoView?.({ block: 'center' });
  return panel;
}

/**
 * The checkout sends the buyer back to the site with `#license=<key>`. Take the
 * key, check it, store it, and remove it from the address bar either way so it
 * is not bookmarked or shared by accident.
 */
export async function activateFromUrl(env = browserEnv()) {
  if (!proIsLive(env.cfg)) return null;
  const token = licenseFromHash(env.location.hash);
  if (!token) return null;
  env.history.replaceState(null, '', `${env.location.pathname}${env.location.search || ''}`);

  const result = await activateLicense(token, env);
  const document = env.document;
  ensureStyle(document);
  const note = make(document, 'p', 'pro-activation');
  note.id = 'pro-activation';
  note.setAttribute('role', 'status');
  const { productName } = env.cfg;
  if (!result.valid) note.textContent = `${invalidText(result.reason)} If you paid and this keeps happening, reply to your receipt.`;
  else if (!result.stored) note.textContent = `${productName} is active until you leave this page, but this browser would not store the key. Keep the link from your receipt to activate again.`;
  else note.textContent = `${productName} is active in this browser. Open any image converter and choose "Convert a whole folder".`;
  mount(document, note);
  return result;
}
