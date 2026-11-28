// Shared helpers for the cloud-save serverless functions (files starting with "_" are not routes on Vercel).
//
// Required environment variables (Vercel → Project → Settings → Environment Variables):
//   BOLAC_ACCOUNTS               "user1:pass1,user2:pass2,user3:pass3"   – the allowed accounts
//   SUPABASE_URL                 https://<project-ref>.supabase.co
//   SUPABASE_SECRET_KEY          secret key (sb_secret_...) or legacy service_role key – server only, never in the client
// Optional:
//   SUPABASE_SAVES_TABLE         defaults to bolac_saves (see mod-src/README.md for the SQL)
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_SAVE_BYTES = 2 * 1024 * 1024;

export function config() {
  const accounts = new Map();
  for (const entry of (process.env.BOLAC_ACCOUNTS || '').split(',')) {
    const sep = entry.indexOf(':');
    if (sep <= 0) continue;
    const user = entry.slice(0, sep).trim();
    const pass = entry.slice(sep + 1).trim();
    if (/^[A-Za-z0-9_-]{1,32}$/.test(user) && pass) accounts.set(user, pass);
  }
  return {
    accounts,
    // Also accept the names set by Vercel's Supabase integration.
    supabaseUrl: (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, ''),
    supabaseKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    table: process.env.SUPABASE_SAVES_TABLE || 'bolac_saves',
  };
}

export function isConfigured(cfg) {
  return cfg.accounts.size > 0 && !!cfg.supabaseUrl && !!cfg.supabaseKey;
}

export const NOT_CONFIGURED_MESSAGE = 'Server chưa cấu hình lưu trữ online (BOLAC_ACCOUNTS, SUPABASE_URL, SUPABASE_SECRET_KEY).';

function secret(cfg) {
  // Derived from the deployment's secrets so no extra variable is needed; changing either invalidates sessions.
  return createHash('sha256').update(`bolac-session:${cfg.supabaseKey}:${process.env.BOLAC_ACCOUNTS || ''}`).digest();
}

function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function checkPassword(cfg, user, pass) {
  const expected = cfg.accounts.get(user);
  // Compare even for unknown users so response time does not reveal which accounts exist.
  return safeEqual(expected ?? '\u0000no-account', pass ?? '') && expected !== undefined;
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
    if (typeof data.u !== 'string' || !cfg.accounts.has(data.u) || !(data.exp > Date.now())) return null;
    return data.u;
  } catch {
    return null;
  }
}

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

/** Calls Supabase's REST API (PostgREST) with the server key. */
async function supabase(cfg, method, query, body, prefer) {
  const headers = { apikey: cfg.supabaseKey, Accept: 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only use the apikey header.
  if (cfg.supabaseKey.startsWith('eyJ')) headers.Authorization = `Bearer ${cfg.supabaseKey}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/${encodeURIComponent(cfg.table)}${query}`, {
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
    throw new Error(
      missingTable
        ? `Supabase table "${cfg.table}" does not exist: run the SQL from mod-src/README.md.`
        : `Supabase ${method} failed (${res.status}): ${data?.message || 'unknown error'}`
    );
  }
  return data;
}

/** Returns { bundle, updatedAt } for the user, or null when nothing is saved yet. */
export async function readSave(cfg, user) {
  const rows = await supabase(cfg, 'GET', `?username=eq.${encodeURIComponent(user)}&select=bundle,updated_at`);
  const row = Array.isArray(rows) ? rows[0] : null;
  // Postgres returns "...+00:00"; normalise to the ISO form the client stored after saving.
  return row ? { bundle: row.bundle, updatedAt: new Date(row.updated_at).toISOString() } : null;
}

/** Inserts or replaces the user's save in one request. */
export async function writeSave(cfg, user, bundle, updatedAt) {
  await supabase(cfg, 'POST', '?on_conflict=username', { username: user, bundle, updated_at: updatedAt }, 'resolution=merge-duplicates,return=minimal');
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
