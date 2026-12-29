/**
 * IrisFiles - result moment, the panel.
 *
 * converter.js calls notifyDownload() after it hands a file to the browser, so
 * every tool gets this without its own code. Rules live in
 * result-moment-core.js; this file only draws and stores.
 *
 * It must never break a download: everything here is deferred and wrapped, and
 * outside a browser it does nothing.
 */
import { STORAGE_KEY, parseState, shouldShow, recordAnswer, feedbackTarget, toolName } from './result-moment-core.js';
import { SITE } from './site-config.js';
import { PRO, proIsLive } from './pro-config.js';

const PANEL_ID = 'result-moment';
const STYLE_ID = 'result-moment-style';
const CSS = `
.result-moment{margin:1rem 0;padding:1rem 1.25rem;border:1px solid var(--border,#dde5e0);border-radius:var(--radius,16px);background:var(--surface,#fff);box-shadow:var(--shadow,none);font-size:.95rem;line-height:1.5}
.result-moment p{margin:0 0 .6rem}
.result-moment__lead{color:var(--text-muted,#66736c);font-size:.85rem}
.result-moment__question{font-weight:600}
.result-moment__actions{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
.result-moment__actions .btn{padding:.45rem .9rem;font-size:.85rem;text-decoration:none}
.result-moment__quiet{margin-left:auto;background:none;border:0;color:var(--text-muted,#66736c);font-size:.8rem;cursor:pointer;text-decoration:underline}
.result-moment__offer{margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--border,#dde5e0)}
`;

function make(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function actionButton(document, label, className = 'btn btn--secondary') {
  const btn = make(document, 'button', className, label);
  btn.type = 'button';
  return btn;
}

function externalLink(document, label, href, className = 'btn btn--primary') {
  const link = make(document, 'a', className, label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

export function createResultMoment(env) {
  let shown = false;

  function readState() {
    try { return parseState(env.storage.getItem(STORAGE_KEY)); } catch { return parseState(null); }
  }
  function saveAnswer(answer) {
    try {
      env.storage.setItem(STORAGE_KEY, JSON.stringify(recordAnswer(readState(), answer, env.now())));
    } catch { /* private mode: the answer simply is not remembered */ }
  }

  function ensureStyle(document) {
    if (document.getElementById(STYLE_ID)) return;
    const style = make(document, 'style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  // Under the page's own result area, so it is in view where the person just
  // clicked. The generic converters, the GIF tools and the landing page each
  // name theirs differently.
  function mount(document, panel) {
    for (const selector of ['.batch-actions', '#file-list', '#gif-result', '#route-panel']) {
      const anchor = document.querySelector(selector);
      if (anchor) { anchor.insertAdjacentElement('afterend', panel); return; }
    }
    const below = document.querySelector('.related-tools') || document.querySelector('.faq');
    if (below) below.insertAdjacentElement('beforebegin', panel);
    else (document.querySelector('main') || document.body).appendChild(panel);
  }

  function showThanks(document, panel) {
    panel.textContent = '';
    panel.append(make(document, 'p', 'result-moment__question', 'Glad it worked.'));
    panel.append(make(document, 'p', '',
      'IrisFiles is free, with no ads and no tracking. If it saved you time, you can support its development.'));
    const actions = make(document, 'div', 'result-moment__actions');
    if (env.site.supportUrl) actions.append(externalLink(document, 'Support IrisFiles', env.site.supportUrl));
    const copy = actionButton(document, 'Copy link to this tool');
    copy.dataset.copyLink = '1';
    copy.addEventListener('click', () => {
      const url = `${env.location.origin}${env.location.pathname}`;
      Promise.resolve(env.clipboard?.writeText(url))
        .then(() => { copy.textContent = 'Link copied'; })
        .catch(() => { copy.textContent = url; });
    });
    actions.append(copy);
    panel.append(actions);

    if (proIsLive(env.pro)) {
      const offer = make(document, 'div', 'result-moment__offer');
      offer.append(make(document, 'p', '',
        `Converting whole folders? ${env.pro.productName} converts a folder and its sub-folders in one go and saves the results straight to a folder you pick. ${env.pro.priceLabel}.`));
      const open = actionButton(document, `See ${env.pro.productName}`);
      open.dataset.openPro = '1';
      open.addEventListener('click', () => env.openPro());
      offer.append(open);
      panel.append(offer);
    }
  }

  function showReport(document, panel) {
    panel.textContent = '';
    panel.append(make(document, 'p', 'result-moment__question', 'Sorry about that.'));
    const target = feedbackTarget(env.site, toolName(env.location.pathname));
    if (!target) return;
    panel.append(make(document, 'p', '',
      'Say what went wrong so it can be fixed. The report names this tool only; nothing about your file is included, and nothing is sent until you send it.'));
    const actions = make(document, 'div', 'result-moment__actions');
    actions.append(externalLink(document, target.kind === 'mail' ? 'Report by email' : 'Report on GitHub', target.href));
    panel.append(actions);
  }

  function render() {
    const document = env.document;
    ensureStyle(document);
    const panel = make(document, 'section', 'result-moment');
    panel.id = PANEL_ID;
    panel.setAttribute('aria-label', 'Did this work?');

    panel.append(make(document, 'p', 'result-moment__lead', 'Converted on your device. Nothing was uploaded.'));
    panel.append(make(document, 'p', 'result-moment__question', 'Did this do the job?'));
    const actions = make(document, 'div', 'result-moment__actions');
    const answers = [
      ['yes', 'Yes', 'btn btn--primary', () => showThanks(document, panel)],
      ['no', 'Not quite', 'btn btn--secondary', () => showReport(document, panel)],
      ['dismissed', 'Dismiss', 'result-moment__quiet', () => panel.remove()],
    ];
    for (const [answer, label, className, after] of answers) {
      const btn = actionButton(document, label, className);
      btn.dataset.answer = answer;
      btn.addEventListener('click', () => { saveAnswer(answer); after(); });
      actions.append(btn);
    }
    panel.append(actions);
    mount(document, panel);
  }

  return {
    notify() {
      try {
        if (!env.document) return;
        // Read now: the download click is what makes this "user started".
        const userInitiated = env.userInitiated();
        env.defer(() => {
          try {
            if (!shouldShow({ state: readState(), now: env.now(), userInitiated, shownThisPage: shown })) return;
            shown = true;
            render();
          } catch { /* never surface to the page */ }
        });
      } catch { /* never surface to the download path */ }
    },
  };
}

function browserEnv() {
  const g = globalThis;
  return {
    document: g.document,
    get storage() { return g.localStorage; },
    now: () => Date.now(),
    // Sticky activation: false only when no person has touched this page, which
    // is the case for a conversion an in-browser agent runs through WebMCP.
    userInitiated: () => g.navigator?.userActivation?.hasBeenActive ?? true,
    location: g.location,
    site: SITE,
    pro: PRO,
    defer: fn => g.setTimeout(fn, 400),
    openPro: () => { import('./pro-ui.js').then(m => m.openProPanel()).catch(() => {}); },
    clipboard: g.navigator?.clipboard,
  };
}

let shared = null;

/** Called by every download path. Safe to call anywhere, any number of times. */
export function notifyDownload() {
  try {
    if (typeof document === 'undefined') return;
    shared ||= createResultMoment(browserEnv());
    shared.notify();
  } catch { /* never surface to the download path */ }
}
