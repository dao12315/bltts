import type { LocalProfileSummary, SaveFileBundle } from '../types';
import { exportSaveBundle, queuePendingImport } from './saveManager';

const PROFILE_DB_NAME = 'bolac-local-profiles-v1';
const PROFILE_STORE = 'profiles';
const ACTIVE_PROFILE_KEY = 'bolac.activeProfileId.v1';

interface StoredProfile {
  id: string;
  name: string;
  updatedAt: string;
  bundle: SaveFileBundle | null;
}

function openProfileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PROFILE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROFILE_STORE)) {
        db.createObjectStore(PROFILE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readAllStored(): Promise<StoredProfile[]> {
  const db = await openProfileDb();
  try {
    return await new Promise<StoredProfile[]>((resolve, reject) => {
      const tx = db.transaction(PROFILE_STORE, 'readonly');
      const req = tx.objectStore(PROFILE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredProfile[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function putStored(profile: StoredProfile): Promise<void> {
  const db = await openProfileDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROFILE_STORE, 'readwrite');
      tx.objectStore(PROFILE_STORE).put(profile);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function ensureDefaultProfile(): Promise<{ activeId: string; profiles: LocalProfileSummary[] }> {
  let list = await readAllStored();
  if (list.length === 0) {
    const def: StoredProfile = {
      id: 'default',
      name: 'Mặc định',
      updatedAt: new Date().toISOString(),
      bundle: null,
    };
    await putStored(def);
    list = [def];
  }
  let activeId = localStorage.getItem(ACTIVE_PROFILE_KEY) || 'default';
  if (!list.some((p) => p.id === activeId)) {
    activeId = list[0].id;
    localStorage.setItem(ACTIVE_PROFILE_KEY, activeId);
  }
  return {
    activeId,
    profiles: list.map((p) => ({
      id: p.id,
      name: p.name,
      updatedAt: p.updatedAt,
      recordCount: p.bundle ? Object.keys(p.bundle.records).length : 0,
    })),
  };
}

export async function saveActiveProfileSnapshot(appId: string): Promise<void> {
  if (!appId) return;
  const { activeId } = await ensureDefaultProfile();
  const list = await readAllStored();
  const current = list.find((p) => p.id === activeId);
  if (!current) return;
  const bundle = await exportSaveBundle(appId);
  await putStored({
    ...current,
    updatedAt: new Date().toISOString(),
    bundle,
  });
}

export async function createProfileAndSwitch(rawName: string, currentAppId: string): Promise<void> {
  const cleanName = rawName.trim().slice(0, 24);
  if (!cleanName) throw new Error('Tên tài khoản không được để trống.');
  await saveActiveProfileSnapshot(currentAppId);
  const newId = `p_${Date.now().toString(36)}`;
  const targetAppId = currentAppId || 'bolac109';
  const emptyBundle: SaveFileBundle = {
    format: 'bolac-rms-v1',
    exportedAt: new Date().toISOString(),
    appId: targetAppId,
    records: {},
  };
  await putStored({
    id: newId,
    name: cleanName,
    updatedAt: new Date().toISOString(),
    bundle: emptyBundle,
  });
  localStorage.setItem(ACTIVE_PROFILE_KEY, newId);
  await queuePendingImport({ kind: 'json', bundle: emptyBundle, replaceAll: true });
}

export async function switchToProfile(targetId: string, currentAppId: string): Promise<void> {
  const activeId = localStorage.getItem(ACTIVE_PROFILE_KEY) || 'default';
  if (targetId === activeId) return;
  await saveActiveProfileSnapshot(currentAppId);
  const list = await readAllStored();
  const target = list.find((p) => p.id === targetId);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  localStorage.setItem(ACTIVE_PROFILE_KEY, target.id);
  const bundle: SaveFileBundle = target.bundle ?? {
    format: 'bolac-rms-v1',
    exportedAt: new Date().toISOString(),
    appId: currentAppId || 'bolac109',
    records: {},
  };
  await queuePendingImport({ kind: 'json', bundle, replaceAll: true });
}
