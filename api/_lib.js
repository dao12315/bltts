// Shared helpers for the cloud-save serverless functions (files starting with "_" are not routes on Vercel).
//
// Required environment variables (Vercel → Project → Settings → Environment Variables):
//   BOLAC_ACCOUNTS      "user1:pass1,user2:pass2,user3:pass3"   – the allowed accounts
//   GITHUB_TOKEN        fine-grained token with "Contents: Read and write" on the repository
// Optional:
//   GITHUB_REPO         "owner/name" (default: dao12315/bltts)
//   GITHUB_DATA_BRANCH  branch holding the saves (default: game-data)
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_SAVE_BYTES = 900 * 1024; // GitHub's contents API returns inline content only below 1 MB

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
    githubToken: process.env.GITHUB_TOKEN || '',
    repo: process.env.GITHUB_REPO || 'dao12315/bltts',
    branch: process.env.GITHUB_DATA_BRANCH || 'game-data',
  };
}

export function isConfigured(cfg) {
  return cfg.accounts.size > 0 && !!cfg.githubToken;
}

function secret(cfg) {
  // Derived from the deployment's secrets so no extra variable is needed; changing either invalidates sessions.
  return createHash('sha256').update(`bolac-session:${cfg.githubToken}:${process.env.BOLAC_ACCOUNTS || ''}`).digest();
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

async function github(cfg, method, path, body) {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'bolac-cloud-save',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  return { status: res.status, data };
}

export function savePath(user) {
  return `saves/${user}.json`;
}

/** Reads a JSON file from the data branch. Returns { json, sha } or null when the file or branch does not exist. */
export async function readDataFile(cfg, path) {
  const { status, data } = await github(cfg, 'GET', `/contents/${path}?ref=${encodeURIComponent(cfg.branch)}`);
  if (status === 404) return null;
  if (status !== 200 || typeof data?.content !== 'string') {
    throw new Error(`GitHub read failed (${status}): ${data?.message || 'unknown error'}`);
  }
  const json = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
  return { json, sha: data.sha };
}

async function ensureBranch(cfg) {
  const ref = await github(cfg, 'GET', `/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
  if (ref.status === 200) return;
  const repo = await github(cfg, 'GET', '');
  const base = await github(cfg, 'GET', `/git/ref/heads/${encodeURIComponent(repo.data?.default_branch || 'main')}`);
  const sha = base.data?.object?.sha;
  if (!sha) throw new Error(`Cannot find the default branch to create "${cfg.branch}" (${base.status}).`);
  const created = await github(cfg, 'POST', '/git/refs', { ref: `refs/heads/${cfg.branch}`, sha });
  if (created.status !== 201 && created.status !== 422) {
    throw new Error(`Cannot create branch "${cfg.branch}" (${created.status}): ${created.data?.message || ''}`);
  }
}

/** Creates or updates a JSON file on the data branch as one commit; retries once on a concurrent update. */
export async function writeDataFile(cfg, path, json, message) {
  const content = Buffer.from(JSON.stringify(json, null, 2) + '\n', 'utf8').toString('base64');
  for (let attempt = 0; attempt < 2; attempt++) {
    let existing = null;
    try {
      existing = await readDataFile(cfg, path);
    } catch (err) {
      if (attempt > 0) throw err;
    }
    if (!existing) await ensureBranch(cfg);
    const { status, data } = await github(cfg, 'PUT', `/contents/${path}`, {
      message,
      content,
      branch: cfg.branch,
      ...(existing ? { sha: existing.sha } : {}),
    });
    if (status === 200 || status === 201) return;
    if (status !== 409 && status !== 422) {
      throw new Error(`GitHub write failed (${status}): ${data?.message || 'unknown error'}`);
    }
  }
  throw new Error('GitHub write conflict, please retry.');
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
