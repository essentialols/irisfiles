// A very small DOM, enough to run the page glue (result moment, Pro panel,
// folder mode) under node:test. It implements only what those modules use; a
// module that reaches for more fails loudly here, which is the point.
class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.ownerDocument = doc;
    this.children = []; this.parentElement = null; this._text = '';
    this.attributes = {}; this.dataset = {}; this.style = {}; this.listeners = {};
    this.className = ''; this.id = ''; this.hidden = false; this.disabled = false; this.value = '';
  }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = String(value); }
  setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'id') this.id = String(value); }
  getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  appendChild(node) { node.remove(); node.parentElement = this; this.children.push(node); return node; }
  remove() {
    const p = this.parentElement;
    if (p) { p.children = p.children.filter(c => c !== this); this.parentElement = null; }
  }
  insertAdjacentElement(position, node) {
    if (position === 'beforeend') return this.appendChild(node);
    const p = this.parentElement;
    if (!p) throw new Error('insertAdjacentElement on a detached node');
    node.remove();
    const i = p.children.indexOf(this);
    p.children.splice(position === 'afterend' ? i + 1 : i, 0, node);
    node.parentElement = p;
    return node;
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, extra = {}) {
    const event = { type, target: this, preventDefault() { this.defaultPrevented = true; }, defaultPrevented: false, ...extra };
    for (const fn of this.listeners[type] || []) fn(event);
    return event;
  }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { this.ownerDocument.activeElement = this; }
  _matches(sel) {
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1));
    const attr = sel.match(/^\[([a-z-]+)(?:="([^"]*)")?\]$/);
    if (attr) {
      const key = attr[1].startsWith('data-') ? null : attr[1];
      const value = key ? this.getAttribute(key) : this.dataset[attr[1].slice(5).replace(/-([a-z])/g, (_m, c) => c.toUpperCase())];
      return attr[2] === undefined ? value != null : value === attr[2];
    }
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = node => { for (const c of node.children) { if (c._matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

export function fakeDocument() {
  const doc = { activeElement: null };
  doc.createElement = tag => new El(tag, doc);
  doc.documentElement = new El('html', doc);
  doc.head = doc.documentElement.appendChild(new El('head', doc));
  doc.body = doc.documentElement.appendChild(new El('body', doc));
  doc.querySelector = sel => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
  doc.getElementById = id => doc.querySelector(`#${id}`);
  return doc;
}

// A converter page as the glue sees it: <main> with a file list and batch actions.
export function fakePage() {
  const document = fakeDocument();
  const main = document.body.appendChild(document.createElement('main'));
  const dropZone = main.appendChild(document.createElement('div')); dropZone.id = 'drop-zone';
  const list = main.appendChild(document.createElement('div')); list.id = 'file-list';
  const actions = main.appendChild(document.createElement('div')); actions.className = 'batch-actions';
  return { document, main, list, actions, dropZone };
}

export function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
    dump: () => Object.fromEntries(data),
  };
}
