// Shared helpers for the cloud-save serverless functions (files starting with "_" are not routes on Vercel).
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   SUPABASE_URL           https://<project-ref>.supabase.co                                   (required)
//   SUPABASE_SECRET_KEY    secret key sb_secret_... (or legacy SUPABASE_SERVICE_ROLE_KEY)      (required, server only)
//   BOLAC_INVITE_CODE      when set, sign-up requires this code                                (optional)
// Tables: see supabase/schema.sql.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_SAVE_BYTES = 2 * 1024 * 1024;
const ACCOUNTS_TABLE = 'bolac_accounts';
const SAVES_TABLE = 'bolac_saves';
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function config() {
  return {
    // Also accept the names set by Vercel's Supabase integration.
    supabaseUrl: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, ''),
    supabaseKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    inviteCode: (process.env.BOLAC_INVITE_CODE || '').trim(),
  };
}

export function isConfigured(cfg) {
  return !!cfg.supabaseUrl && !!cfg.supabaseKey;
}

export const NOT_CONFIGURED_MESSAGE = 'Server chưa cấu hình lưu trữ online (SUPABASE_URL, SUPABASE_SECRET_KEY).';

// ---------- accounts ----------

/** Lower-cases the name so "An" and "an" are the same account. Returns null when invalid. */
export function normalizeUsername(raw) {
  const user = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z0-9_-]{3,32}$/.test(user) ? user : null;
}

export function passwordProblem(pass) {
  if (typeof pass !== 'string' || pass.length < 6) return 'Mật khẩu cần ít nhất 6 ký tự.';
  if (pass.length > 128) return 'Mật khẩu quá dài (tối đa 128 ký tự).';
  return null;
}

function scryptAsync(pass, salt, params) {
  return new Promise((resolve, reject) =>
    scrypt(pass, salt, params.keylen, { N: params.N, r: params.r, p: params.p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key)
    )
  );
}

/** Format: scrypt$N$r$p$<salt base64url>$<hash base64url> */
export async function hashPassword(pass) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(pass, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function verifyPassword(pass, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    // Unknown user or malformed hash: spend the same time so failures look alike.
    await scryptAsync(String(pass), 'timing-equaliser', SCRYPT);
    return false;
  }
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scryptAsync(String(pass), Buffer.from(salt, 'base64url'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    keylen: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function inviteAccepted(cfg, code) {
  return !cfg.inviteCode || safeEqual(cfg.inviteCode, typeof code === 'string' ? code.trim() : '');
}

export async function findPasswordHash(cfg, user) {
  const rows = await supabase(cfg, 'GET', ACCOUNTS_TABLE, `?username=eq.${encodeURIComponent(user)}&select=password_hash`);
  return Array.isArray(rows) && rows[0] ? rows[0].password_hash : null;
}

/** Inserts the account; throws HttpError(409) when the name is taken. */
export async function createAccount(cfg, user, passwordHash) {
  try {
    await supabase(cfg, 'POST', ACCOUNTS_TABLE, '', { username: user, password_hash: passwordHash }, 'return=minimal');
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Tên tài khoản đã có người dùng.');
    throw err;
  }
}

// ---------- sessions ----------

function secret(cfg) {
  // Derived from the server key so no extra variable is needed; rotating the key signs everyone out.
  return createHash('sha256').update(`bolac-session:${cfg.supabaseKey}`).digest();
}

export function issueToken(cfg, user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = createHmac('sha256', secret(cfg)).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** Returns the user name from a valid "Authorization: Bearer <token>" header, or null. */
export function userFromRequest(cfg, req) {
  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', secret(cfg)).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof data.u === 'string' && data.exp > Date.now() ? data.u : null;
  } catch {
    return null;
  }
}

// ---------- http ----------

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_SAVE_BYTES * 2) throw new Error('payload too large');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

// ---------- supabase ----------

/** Calls Supabase's REST API (PostgREST) with the server key. Errors carry Postgres' `code`. */
async function supabase(cfg, method, table, query, body, prefer) {
  const headers = { apikey: cfg.supabaseKey, Accept: 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only use the apikey header.
  if (cfg.supabaseKey.startsWith('eyJ')) headers.Authorization = `Bearer ${cfg.supabaseKey}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/${table}${query}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    const missingTable = data?.code === '42P01' || data?.code === 'PGRST205';
    const noPrivilege = data?.code === '42501';
    const err = new Error(
      missingTable
        ? `Supabase table "${table}" does not exist: run supabase/schema.sql.`
        : noPrivilege
          ? `Supabase refused access to "${table}": check SUPABASE_SECRET_KEY is the secret/service_role key and run supabase/schema.sql (grants).`
          : `Supabase ${method} ${table} failed (${res.status}): ${data?.message || 'unknown error'}`
    );
    err.code = data?.code;
    throw err;
  }
  return data;
}

/** Returns { bundle, updatedAt } for the user, or null when nothing is saved yet. */
export async function readSave(cfg, user) {
  const rows = await supabase(cfg, 'GET', SAVES_TABLE, `?username=eq.${encodeURIComponent(user)}&select=bundle,updated_at`);
  const row = Array.isArray(rows) ? rows[0] : null;
  // Postgres returns "...+00:00"; normalise to the ISO form the client stored after saving.
  return row ? { bundle: row.bundle, updatedAt: new Date(row.updated_at).toISOString() } : null;
}

/** Inserts or replaces the user's save in one request. */
export async function writeSave(cfg, user, bundle, updatedAt) {
  await supabase(
    cfg,
    'POST',
    SAVES_TABLE,
    '?on_conflict=username',
    { username: user, bundle, updated_at: updatedAt },
    'resolution=merge-duplicates,return=minimal'
  );
}

/** Accepts only the save bundle format produced by the web player. */
export function validateBundle(bundle) {
  if (!bundle || bundle.format !== 'bolac-rms-v1' || typeof bundle.appId !== 'string') return 'Sai định dạng save.';
  if (!bundle.records || typeof bundle.records !== 'object' || Array.isArray(bundle.records)) return 'Thiếu dữ liệu records.';
  for (const [name, b64] of Object.entries(bundle.records)) {
    if (!name || name.includes('/') || name.includes('..') || typeof b64 !== 'string') return `Bản ghi không hợp lệ: ${name}`;
  }
  if (Buffer.byteLength(JSON.stringify(bundle), 'utf8') > MAX_SAVE_BYTES) return 'Dữ liệu save quá lớn.';
  return null;
}
