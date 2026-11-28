import type { SaveFileBundle } from '../types';

const SESSION_KEY = 'bolac.cloud.session.v1';
const SYNC_KEY = 'bolac.cloud.sync.v1';
const API_BASE = '/api';

export interface CloudSession {
  user: string;
  token: string;
}

/** What this device last exchanged with the server, used to skip unchanged uploads and detect newer saves. */
export interface CloudSyncState {
  user: string;
  hash: string;
  updatedAt: string;
}

export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Sign-up was refused because the server requires an invite code. */
    readonly needInvite = false
  ) {
    super(message);
  }
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function getSession(): CloudSession | null {
  const s = readJson<CloudSession>(SESSION_KEY);
  return s && typeof s.user === 'string' && typeof s.token === 'string' ? s : null;
}

export function getSyncState(): CloudSyncState | null {
  const s = readJson<CloudSyncState>(SYNC_KEY);
  const session = getSession();
  return s && session && s.user === session.user ? s : null;
}

export function setSyncState(state: CloudSyncState): void {
  localStorage.setItem(SYNC_KEY, JSON.stringify(state));
}

export function logout(): void {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SYNC_KEY);
}

async function request<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new CloudError('Không kết nối được server.', 0);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON reply (e.g. the static dev server has no /api): handled below.
  }
  if (!data) {
    // e.g. `vite dev` answers /api/* with index.html: the functions only exist on Vercel.
    throw new CloudError('Server chưa có API lưu online (chỉ chạy khi deploy lên Vercel).', res.status);
  }
  if (!res.ok) {
    if (res.status === 401 && token) logout();
    throw new CloudError(data.error || `Lỗi server (${res.status}).`, res.status, data.needInvite === true);
  }
  return data as T;
}

function startSession(data: { user: string; token: string }): CloudSession {
  const session = { user: data.user, token: data.token };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  localStorage.removeItem(SYNC_KEY);
  return session;
}

export async function login(user: string, pass: string): Promise<CloudSession> {
  return startSession(await request('POST', '/login', { user: user.trim(), pass }));
}

/** Creates the account on the server and signs it in. */
export async function register(user: string, pass: string, invite?: string): Promise<CloudSession> {
  return startSession(await request('POST', '/register', { user: user.trim(), pass, invite }));
}

function requireSession(): CloudSession {
  const session = getSession();
  if (!session) throw new CloudError('Chưa đăng nhập.', 401);
  return session;
}

export async function pullSave(): Promise<{ bundle: SaveFileBundle | null; updatedAt: string | null }> {
  const session = requireSession();
  return request('GET', '/save', undefined, session.token);
}

export async function pushSave(bundle: SaveFileBundle): Promise<string> {
  const session = requireSession();
  const data = await request<{ updatedAt: string }>('PUT', '/save', { bundle }, session.token);
  setSyncState({ user: session.user, hash: await hashBundle(bundle), updatedAt: data.updatedAt });
  return data.updatedAt;
}

/** Content hash of the save records only (the export timestamp changes on every export). */
export async function hashBundle(bundle: SaveFileBundle): Promise<string> {
  const names = Object.keys(bundle.records).sort();
  const text = names.map((n) => `${n}=${bundle.records[n]}`).join('\n');
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return `${text.length}:${h}`;
}
