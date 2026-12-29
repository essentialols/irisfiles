// A small in-memory stand-in for the File System Access API handles that
// folder mode walks and writes, enough to run js/folder-core.js under Node.
export class FakeFile {
  constructor(name, content = 'x') { this.name = name; this.content = content; this.size = String(content).length; }
}

function notFound(name) {
  const err = new Error(`${name} not found`);
  err.name = 'NotFoundError';
  return err;
}

export class FakeFileHandle {
  constructor(name, content, dir) { this.kind = 'file'; this.name = name; this._content = content; this._dir = dir; }
  async getFile() {
    if (this._dir?.unreadable?.has(this.name)) throw new Error('permission denied');
    return new FakeFile(this.name, this._content);
  }
  async createWritable() {
    const handle = this;
    const dir = this._dir;
    if (dir?.unwritable?.has(this.name)) throw new Error('disk full');
    let pending = null;
    return {
      async write(data) { pending = data; },
      async close() { handle._content = pending; dir.writes.push(handle.name); },
      async abort() { pending = null; dir.aborted.push(handle.name); },
    };
  }
}

export class FakeDirHandle {
  constructor(name, tree = {}) {
    this.kind = 'directory';
    this.name = name;
    this.entriesMap = new Map();
    this.writes = [];
    this.aborted = [];
    this.unreadable = new Set();
    this.unwritable = new Set();
    for (const [key, value] of Object.entries(tree)) {
      this.entriesMap.set(key, value && typeof value === 'object'
        ? new FakeDirHandle(key, value)
        : new FakeFileHandle(key, value, this));
    }
  }
  async *values() { for (const handle of this.entriesMap.values()) yield handle; }
  async getDirectoryHandle(name, { create = false } = {}) {
    if (this.accessRevoked) { const err = new Error('permission was withdrawn'); err.name = 'NotAllowedError'; throw err; }
    const found = this.entriesMap.get(name);
    if (found?.kind === 'directory') return found;
    if (found) { const err = new Error('type mismatch'); err.name = 'TypeMismatchError'; throw err; }
    if (!create) throw notFound(name);
    const dir = new FakeDirHandle(name);
    this.entriesMap.set(name, dir);
    return dir;
  }
  async getFileHandle(name, { create = false } = {}) {
    if (this.accessRevoked) { const err = new Error('permission was withdrawn'); err.name = 'NotAllowedError'; throw err; }
    const found = this.entriesMap.get(name);
    if (found?.kind === 'file') return found;
    if (found) { const err = new Error('type mismatch'); err.name = 'TypeMismatchError'; throw err; }
    if (!create) throw notFound(name);
    const file = new FakeFileHandle(name, null, this);
    this.entriesMap.set(name, file);
    return file;
  }
  // Test helper: a flat listing of every file under this directory.
  listing(prefix = '') {
    const out = {};
    for (const [name, handle] of this.entriesMap) {
      if (handle.kind === 'directory') Object.assign(out, handle.listing(`${prefix}${name}/`));
      else out[`${prefix}${name}`] = handle._content;
    }
    return out;
  }
}
