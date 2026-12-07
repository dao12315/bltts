import type { SaveFileBundle } from '../types';

const PENDING_DB_NAME = 'bolac-web-pending-saves';
const PENDING_STORE = 'pending';
const PENDING_KEY = 'import-payload';

/** Known RecordStore names used by bolac109.jar (plus generic fallbacks). */
const KNOWN_RMS_NAMES = [
  'BLTSUnlock',
  'BLTSCustomMaps',
  'BoLacMusic',
  'BLTSCheatPrefs',
  'BLTSCheatSlot1',
  'BLTSCheatSlot2',
  'BLTSCheatSlot3',
  'BLTSCheatSlot4',
  'BLTSCheatSlot5',
  'tribes',
  'tribes0',
  'tribes1',
  'tribes2',
  'tribes3',
  'tribes4',
  'save0',
  'save1',
  'save2',
  'save3',
  'save4',
  'options',
  'settings',
];

export type PendingImport =
  | { kind: 'json'; bundle: SaveFileBundle; replaceAll?: boolean }
  | { kind: 'zip'; bytes: ArrayBuffer };

function openPendingDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PENDING_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDING_STORE)) {
        db.createObjectStore(PENDING_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function queuePendingImport(payload: PendingImport): Promise<void> {
  const db = await openPendingDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, 'readwrite');
      tx.objectStore(PENDING_STORE).put(payload, PENDING_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function consumePendingImport(): Promise<PendingImport | null> {
  const db = await openPendingDb();
  try {
    const payload = await new Promise<PendingImport | null>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, 'readwrite');
      const store = tx.objectStore(PENDING_STORE);
      const getReq = store.get(PENDING_KEY);
      getReq.onsuccess = () => {
        const result = (getReq.result as PendingImport | undefined) ?? null;
        if (result) {
          store.delete(PENDING_KEY);
        }
        resolve(result);
      };
      getReq.onerror = () => reject(getReq.error);
    });
    return payload;
  } finally {
    db.close();
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Lightweight discovery of RMS record names from IndexedDB keys only (no file reads).
 */
export async function discoverRmsRecordNames(appId: string): Promise<string[]> {
  const found = new Set<string>();
  const rmsPrefix = `/${appId}/rms/`;
  const filesRmsPrefix = `/files/${appId}/rms/`;
  if (typeof indexedDB.databases !== 'function') return [];
  try {
    const dbs = await indexedDB.databases();
    await Promise.all(
      dbs.map((info) =>
        info.name && info.name !== PENDING_DB_NAME
          ? scanCheerpJDatabaseKeys(info.name, rmsPrefix, filesRmsPrefix, found)
          : Promise.resolve()
      )
    );
  } catch {
    // Ignore IDB enumeration failures
  }
  return [...found];
}

/**
 * Discovers RMS file entries directly from CheerpJ's IndexedDB backing store
 * as well as probing known RecordStore names via `cjFileBlob`.
 */
export async function listAndReadRmsRecords(appId: string): Promise<Record<string, Uint8Array>> {
  const records: Record<string, Uint8Array> = {};
  const rmsPrefix = `/${appId}/rms/`;
  const filesRmsPrefix = `/files/${appId}/rms/`;

  // 1. Scan all IndexedDB databases created by CheerpJ in parallel for /rms/ entries
  if (typeof indexedDB.databases === 'function') {
    try {
      const dbs = await indexedDB.databases();
      await Promise.all(
        dbs.map((info) =>
          info.name && info.name !== PENDING_DB_NAME
            ? scanCheerpJDatabase(info.name, rmsPrefix, filesRmsPrefix, records)
            : Promise.resolve()
        )
      );
    } catch (err) {
      console.warn('Could not enumerate IndexedDB databases:', err);
    }
  }

  // 2. Probe any remaining known RecordStore names not already read from IDB
  const candidateNames = new Set<string>(KNOWN_RMS_NAMES);
  for (let i = 0; i <= 15; i++) {
    candidateNames.add(String(i));
    candidateNames.add(`slot${i}`);
    candidateNames.add(`rms${i}`);
    candidateNames.add(`RMS${i}`);
  }

  const cjBlob = window.cjFileBlob;
  if (typeof cjBlob === 'function') {
    const missing = [...candidateNames].filter((name) => !records[name]);
    await Promise.all(
      missing.map(async (name) => {
        try {
          const blob = await cjBlob(`/files/${appId}/rms/${name}`);
          if (blob && blob.size > 0) {
            records[name] = new Uint8Array(await blob.arrayBuffer());
          }
        } catch {
          // File doesn't exist yet
        }
      })
    );
  }

  return records;
}

function matchRmsKey(keyStr: string, rmsPrefix: string, filesRmsPrefix: string): string | null {
  let matchedName: string | null = null;
  if (keyStr.includes(filesRmsPrefix)) {
    matchedName = keyStr.split(filesRmsPrefix)[1];
  } else if (keyStr.includes(rmsPrefix)) {
    matchedName = keyStr.split(rmsPrefix)[1];
  }
  return matchedName && !matchedName.includes('/') ? matchedName : null;
}

async function forEachCheerpJStore(
  dbName: string,
  visitStore: (store: IDBObjectStore) => Promise<void>
): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    for (const storeName of Array.from(db.objectStoreNames)) {
      const tx = db.transaction(storeName, 'readonly');
      await visitStore(tx.objectStore(storeName));
    }
  } catch {
    // Ignore databases we can't inspect
  } finally {
    db?.close();
  }
}

async function scanCheerpJDatabaseKeys(
  dbName: string,
  rmsPrefix: string,
  filesRmsPrefix: string,
  out: Set<string>
): Promise<void> {
  await forEachCheerpJStore(
    dbName,
    (store) =>
      new Promise<void>((resolve) => {
        try {
          const req = store.getAllKeys();
          req.onsuccess = () => {
            for (const key of req.result ?? []) {
              const name = matchRmsKey(String(key ?? ''), rmsPrefix, filesRmsPrefix);
              if (name) out.add(name);
            }
            resolve();
          };
          req.onerror = () => resolve();
        } catch {
          resolve();
        }
      })
  );
}

async function scanCheerpJDatabase(
  dbName: string,
  rmsPrefix: string,
  filesRmsPrefix: string,
  out: Record<string, Uint8Array>
): Promise<void> {
  await forEachCheerpJStore(
    dbName,
    (store) =>
      new Promise<void>((resolve) => {
        try {
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) {
              resolve();
              return;
            }
            const matchedName = matchRmsKey(String(cursor.key ?? ''), rmsPrefix, filesRmsPrefix);
            if (matchedName) {
              const extracted = extractBytesFromCheerpJValue(cursor.value);
              if (extracted && extracted.length > 0) {
                out[matchedName] = extracted;
              }
            }
            cursor.continue();
          };
          cursorReq.onerror = () => resolve();
        } catch {
          resolve();
        }
      })
  );
}

function extractBytesFromCheerpJValue(val: unknown): Uint8Array | null {
  if (!val) return null;
  if (val instanceof Uint8Array) return val;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    for (const field of ['contents', 'data', 'bytes', 'buffer']) {
      const inner = obj[field];
      if (inner instanceof Uint8Array) return inner;
      if (inner instanceof ArrayBuffer) return new Uint8Array(inner);
    }
  }
  return null;
}

export async function exportSaveBundle(appId: string): Promise<SaveFileBundle> {
  const rawRecords = await listAndReadRmsRecords(appId);
  const records: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(rawRecords)) {
    records[name] = uint8ToBase64(bytes);
  }
  return {
    format: 'bolac-rms-v1',
    exportedAt: new Date().toISOString(),
    appId,
    records,
  };
}
