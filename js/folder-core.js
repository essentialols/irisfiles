/**
 * IrisFiles - folder mode, the engine.
 *
 * Walks a folder the person picked, converts every matching file one at a
 * time, and writes each result straight into a second folder they picked,
 * keeping the sub-folder structure. One file is in memory at a time, so there
 * is no batch cap and no ZIP to build.
 *
 * The handles are the File System Access API's (showDirectoryPicker). This
 * module only calls methods on them and has no DOM access, so it runs under
 * node:test against in-memory handles (test/helpers/fake-fs.mjs).
 *
 * Rules it keeps: never overwrite an existing file, never touch the source
 * files, never drop a file silently (it is converted, failed by name, or
 * counted as skipped).
 */

export function acceptByExtensions(acceptList) {
  const exts = acceptList
    .map(item => String(item).trim().toLowerCase())
    .filter(item => item.startsWith('.') && item.length > 1);
  return name => {
    const lower = String(name).toLowerCase();
    return exts.some(ext => lower.endsWith(ext) && lower.length > ext.length);
  };
}

export async function collectFiles(dir, { accept, signal } = {}) {
  const files = [];
  let skipped = 0;
  async function walk(handle, dirs) {
    const children = [];
    for await (const child of handle.values()) children.push(child);
    children.sort((a, b) => a.name.localeCompare(b.name));
    for (const child of children) {
      if (signal?.aborted) return;
      if (child.name.startsWith('.')) continue;
      if (child.kind === 'directory') await walk(child, [...dirs, child.name]);
      else if (accept(child.name)) files.push({ dirs, name: child.name, handle: child });
      else skipped += 1;
    }
  }
  await walk(dir, []);
  return { files, skipped };
}

async function exists(dir, name) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (err) {
    if (err?.name === 'NotFoundError') return false;
    // A folder already has this name: taken. Anything else (access withdrawn,
    // the folder was removed) is rethrown so the file fails by name. Treating
    // it as "taken" would try new names forever.
    if (err?.name === 'TypeMismatchError') return true;
    throw err;
  }
}

async function freeName(dir, base, ext) {
  let name = `${base}.${ext}`;
  for (let n = 2; await exists(dir, name); n++) {
    if (n > 9999) throw new Error('Too many files already have this name in the destination folder');
    name = `${base} (${n}).${ext}`;
  }
  return name;
}

async function writeResult(destRoot, dirs, sourceName, targetExt, data) {
  let dir = destRoot;
  for (const part of dirs) dir = await dir.getDirectoryHandle(part, { create: true });
  const base = sourceName.replace(/\.[^.]+$/, '');
  const name = await freeName(dir, base, targetExt);
  const handle = await dir.getFileHandle(name, { create: true });
  let writable = null;
  try {
    writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  } catch (err) {
    try { await writable?.abort(); } catch { /* already closed */ }
    try { await dir.removeEntry?.(name); } catch { /* leave it; it holds nothing */ }
    throw err;
  }
}

/**
 * @param {object} options
 * @param options.source   directory handle to read from
 * @param options.dest     directory handle to write into (may be the same one)
 * @param options.accept   (fileName) => boolean
 * @param options.convert  async (File) => Blob | { data: Blob, ext: string }, throws on a file it cannot convert
 * @param options.targetExt extension of the results, without the dot
 * @param options.signal   optional AbortSignal: stops before the next file
 * @param options.onProgress optional ({ done, total, failed, path }) => void
 */
export async function convertFolder({ source, dest, accept, convert, targetExt, signal, onProgress }) {
  const { files, skipped } = await collectFiles(source, { accept, signal });
  const result = { total: files.length, converted: 0, failed: [], skipped, cancelled: false };

  let done = 0;
  for (const entry of files) {
    if (signal?.aborted) { result.cancelled = true; break; }
    const path = [...entry.dirs, entry.name].join('/');
    try {
      const file = await entry.handle.getFile();
      const output = await convert(file);
      // A converter that keeps each file's own format says so per file.
      const named = output && typeof output === 'object' && 'data' in output && 'ext' in output;
      await writeResult(dest, entry.dirs, entry.name, named ? output.ext : targetExt, named ? output.data : output);
      result.converted += 1;
    } catch (err) {
      result.failed.push({ path, error: err?.message || 'Could not convert this file' });
    }
    done += 1;
    onProgress?.({ done, total: files.length, failed: result.failed.length, path });
  }
  if (signal?.aborted && done < files.length) result.cancelled = true;
  return result;
}
