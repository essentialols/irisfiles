/**
 * IrisFiles - paid tier state: does this browser hold a working licence key?
 *
 * Loaded only when the paid tier is live (pro-config.js). The key is stored in
 * this browser under LICENSE_STORAGE_KEY and checked locally; the one network
 * request is a same-origin fetch of the static revocation list, made only when
 * a key is present. If that list cannot be read within a moment the key keeps
 * working, so a paid feature does not stop when the buyer is offline, and a
 * stalled network cannot use up the click that has to open a folder picker.
 */
import { PRO, proIsLive } from './pro-config.js';
import { verifyLicense } from './license.js';

export const LICENSE_STORAGE_KEY = 'iris-license';
const REVOCATION_TIMEOUT_MS = 2000;

// A browser that refuses storage still gets what was paid for until the page
// is closed: the verified key is held here.
export const pageMemory = {};

function browserEnv() {
  const g = globalThis;
  return {
    cfg: PRO,
    get storage() { return g.localStorage; },
    now: () => Date.now() / 1000,
    fetchImpl: (...args) => g.fetch(...args),
    memory: pageMemory,
  };
}

function readKey(env) {
  try {
    const stored = env.storage.getItem(LICENSE_STORAGE_KEY);
    if (stored) return stored;
  } catch { /* storage refused: fall back to this page's memory */ }
  return env.memory?.token || null;
}

async function revokedIds(env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.revocationTimeoutMs ?? REVOCATION_TIMEOUT_MS);
  try {
    const res = await env.fetchImpl(env.cfg.revocationUrl, { cache: 'no-cache', signal: controller.signal });
    if (!res.ok) return [];
    const list = (await res.json())?.revoked;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function proStatus(env = browserEnv()) {
  if (!proIsLive(env.cfg)) return { live: false, active: false, reason: 'off', payload: null };
  const token = readKey(env);
  if (!token) return { live: true, active: false, reason: 'no-license', payload: null };
  const check = await verifyLicense(token, env.cfg.publicKeyJwk, { now: env.now(), revoked: await revokedIds(env) });
  return { live: true, active: check.valid, reason: check.reason, payload: check.payload };
}

/** Checks a key and stores it only if it verifies. */
export async function activateLicense(token, env = browserEnv()) {
  const check = await verifyLicense(String(token || '').trim(), env.cfg.publicKeyJwk, { now: env.now(), revoked: await revokedIds(env) });
  if (!check.valid) return { ...check, stored: false };
  try {
    env.storage.setItem(LICENSE_STORAGE_KEY, String(token).trim());
    return { ...check, stored: true };
  } catch {
    if (env.memory) env.memory.token = String(token).trim();
    return { ...check, stored: false };
  }
}

export function clearLicense(env = browserEnv()) {
  try { env.storage.removeItem(LICENSE_STORAGE_KEY); } catch { /* nothing stored */ }
  if (env.memory) delete env.memory.token;
}
