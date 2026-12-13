const DB_NAME = 'fest_checkin_offline_v2';
const DB_VERSION = 1;

const STORES = {
  BUNDLES: 'offline_bundles',
  SCANS: 'offline_scans',
  BATCHES: 'sync_batches',
  KEYS: 'device_crypto',
};

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not supported in this browser'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.BUNDLES)) {
        db.createObjectStore(STORES.BUNDLES, { keyPath: 'eventId' });
      }
      if (!db.objectStoreNames.contains(STORES.SCANS)) {
        const scansStore = db.createObjectStore(STORES.SCANS, { keyPath: 'clientScanId' });
        scansStore.createIndex('by_event', 'eventId', { unique: false });
        scansStore.createIndex('by_status', 'syncStatus', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.BATCHES)) {
        const batchStore = db.createObjectStore(STORES.BATCHES, { keyPath: 'batchId' });
        batchStore.createIndex('by_event', 'eventId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.KEYS)) {
        db.createObjectStore(STORES.KEYS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function txPromise(storeName, mode, operation) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = operation(store);
        let result;
        if (request && typeof request === 'object' && 'onsuccess' in request) {
          request.onsuccess = () => {
            result = request.result;
          };
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      })
  );
}

async function getOrCreateAesKey() {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const existing = await txPromise(STORES.KEYS, 'readonly', (s) => s.get('local-aes-gcm'));
    if (existing?.key) return existing.key;

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    await txPromise(STORES.KEYS, 'readwrite', (s) => s.put({ id: 'local-aes-gcm', key }));
    return key;
  } catch {
    return null;
  }
}

async function encryptSnapshot(obj) {
  const key = await getOrCreateAesKey();
  if (!key) return { encrypted: false, payload: obj };
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(obj));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return {
      encrypted: true,
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(cipherBuf)),
    };
  } catch {
    return { encrypted: false, payload: obj };
  }
}

async function decryptSnapshot(envelope) {
  if (!envelope) return null;
  if (!envelope.encrypted) return envelope.payload;
  const key = await getOrCreateAesKey();
  if (!key) return null;
  try {
    const iv = new Uint8Array(envelope.iv);
    const cipherBytes = new Uint8Array(envelope.ciphertext);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  } catch {
    return null;
  }
}

export async function saveOfflineBundle(eventId, bundleData) {
  if (!eventId || !bundleData) return null;
  const ticketsMap = {};
  for (const t of bundleData.tickets || []) {
    ticketsMap[String(t.ticketId).toUpperCase()] = {
      ticketId: String(t.ticketId).toUpperCase(),
      status: t.status,
      expiresAt: t.expiresAt || null,
    };
  }

  const sensitivePayload = {
    ticketsMap,
    revokedTicketIds: bundleData.revokedTicketIds || [],
    volunteerAuthorization: bundleData.volunteerAuthorization || null,
  };
  const protectedSnapshot = await encryptSnapshot(sensitivePayload);

  const record = {
    eventId: String(eventId),
    event: bundleData.event,
    bundleVersion: bundleData.bundleVersion || bundleData.generatedAt || new Date().toISOString(),
    publicKeyRawBase64: bundleData.publicKeyRawBase64,
    gates: bundleData.gates || [],
    ticketsCount: (bundleData.tickets || []).length,
    revokedCount: (bundleData.revokedTicketIds || []).length,
    preparedAt: bundleData.generatedAt || new Date().toISOString(),
    protectedSnapshot,
    encryptedAtRest: Boolean(protectedSnapshot.encrypted),
  };

  await txPromise(STORES.BUNDLES, 'readwrite', (store) => store.put(record));
  return {
    ...record,
    ...sensitivePayload,
  };
}

export async function getOfflineBundle(eventId) {
  if (!eventId) return null;
  try {
    const raw = await txPromise(STORES.BUNDLES, 'readonly', (store) => store.get(String(eventId)));
    if (!raw) return null;
    const decrypted = await decryptSnapshot(raw.protectedSnapshot);
    if (!decrypted) return null;
    return {
      ...raw,
      ...decrypted,
    };
  } catch {
    return null;
  }
}

export function isOfflineBundleOutdated(bundle, latestEventUpdatedAt = null) {
  if (!bundle) return true;
  const authExp = bundle.volunteerAuthorization?.expiresAt;
  if (authExp && new Date(authExp).getTime() < Date.now()) return true;
  if (bundle.preparedAt && Date.now() - new Date(bundle.preparedAt).getTime() > 4 * 3600_000) {
    return true;
  }
  if (
    latestEventUpdatedAt &&
    bundle.bundleVersion &&
    new Date(latestEventUpdatedAt).getTime() > new Date(bundle.bundleVersion).getTime()
  ) {
    return true;
  }
  return false;
}

export async function enqueueOfflineScan(scanRecord) {
  const record = {
    ...scanRecord,
    eventId: String(scanRecord.eventId),
    syncStatus: scanRecord.syncStatus || 'pending',
    retryCount: scanRecord.retryCount || 0,
    lastSyncError: scanRecord.lastSyncError || '',
    syncedAt: scanRecord.syncedAt || null,
  };
  await txPromise(STORES.SCANS, 'readwrite', (store) => store.put(record));
  return record;
}

export async function listOfflineScanStats(eventId = '') {
  try {
    const all = (await txPromise(STORES.SCANS, 'readonly', (store) => store.getAll())) || [];
    const scoped = all
      .filter((s) => !eventId || s.eventId === String(eventId))
      .sort((a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime());

    const pending = scoped.filter((s) => s.syncStatus === 'pending');
    const failed = scoped.filter((s) => s.syncStatus === 'failed');
    const synced = scoped.filter((s) => s.syncStatus === 'synced');
    const conflicts = scoped.filter((s) => s.syncStatus === 'conflict');

    const batches = await listSyncBatchesForEvent(eventId);
    const lastSyncedAt = batches[0]?.syncedAt || synced[0]?.syncedAt || null;

    return {
      all: scoped,
      pending,
      failed,
      synced,
      conflicts,
      unsynced: [...pending, ...failed],
      lastSyncedAt,
    };
  } catch {
    return {
      all: [],
      pending: [],
      failed: [],
      synced: [],
      conflicts: [],
      unsynced: [],
      lastSyncedAt: null,
    };
  }
}

export async function isTicketAdmittedLocallyOffline(eventId, ticketId) {
  const code = String(ticketId || '').trim().toUpperCase();
  if (!eventId || !code) return null;
  const { all } = await listOfflineScanStats(eventId);
  return (
    all.find(
      (s) =>
        s.ticketId === code &&
        (s.verificationResult === 'provisional' || s.verificationResult === 'approved')
    ) || null
  );
}

export async function markOfflineScansSynced({ submittedIds, batch }) {
  if (!submittedIds || submittedIds.length === 0) return;
  const conflictMap = new Map(
    (batch?.conflicts || []).map((c) => [c.clientScanId, c])
  );
  const nowIso = new Date().toISOString();

  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SCANS, 'readwrite');
    const store = tx.objectStore(STORES.SCANS);

    for (const id of submittedIds) {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const rec = getReq.result;
        if (!rec) return;
        const conflict = conflictMap.get(id);
        store.put({
          ...rec,
          syncStatus: conflict ? 'conflict' : 'synced',
          syncedAt: nowIso,
          lastSyncError: '',
          ...(conflict
            ? {
                conflictCategory: conflict.conflictCategory || 'already_admitted_online',
                serverReason: conflict.reason,
              }
            : {}),
        });
      };
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function markOfflineScansFailed({ submittedIds, errorMessage }) {
  if (!submittedIds || submittedIds.length === 0) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SCANS, 'readwrite');
    const store = tx.objectStore(STORES.SCANS);

    for (const id of submittedIds) {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const rec = getReq.result;
        if (!rec) return;
        store.put({
          ...rec,
          syncStatus: 'failed',
          retryCount: (rec.retryCount || 0) + 1,
          lastSyncError: errorMessage || 'Temporary network failure',
        });
      };
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveSyncBatchRecord(batch) {
  if (!batch?.batchId) return;
  await txPromise(STORES.BATCHES, 'readwrite', (store) =>
    store.put({
      batchId: batch.batchId,
      eventId: String(batch.eventId),
      summary: batch.summary,
      conflicts: batch.conflicts || [],
      processingStatus: batch.processingStatus,
      syncedAt: new Date().toISOString(),
    })
  );
}

export async function listSyncBatchesForEvent(eventId) {
  if (!eventId) return [];
  try {
    const all = (await txPromise(STORES.BATCHES, 'readonly', (store) => store.getAll())) || [];
    return all
      .filter((b) => b.eventId === String(eventId))
      .sort((a, b) => new Date(b.syncedAt).getTime() - new Date(a.syncedAt).getTime());
  } catch {
    return [];
  }
}

export function getPersistentDeviceId() {
  const KEY = 'fest_scanner_device_id';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = `dev-${crypto.randomUUID().slice(0, 12)}`;
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'web-scanner';
  }
}
