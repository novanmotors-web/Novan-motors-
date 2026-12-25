export type OfflineSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';

export interface OfflineDraft {
  id: string;
  idempotencyKey: string;
  module: string;
  entityType: string;
  label: string;
  payload: Record<string, unknown>;
  status: OfflineSyncStatus;
  errorMessage?: string;
  createdAt: string;
  syncedAt?: string;
}

const DB_NAME = 'novan_erp_offline';
const STORE_NAME = 'sync_queue';
const DB_VERSION = 1;

type SyncHandler = (draft: OfflineDraft) => Promise<void>;
const handlers = new Map<string, SyncHandler>();
const listeners = new Set<() => void>();

export function registerOfflineSyncHandler(moduleKey: string, handler: SyncHandler): void {
  handlers.set(moduleKey, handler);
}

export function subscribeOfflineQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(): void {
  listeners.forEach((fn) => fn());
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('idempotencyKey', 'idempotencyKey', { unique: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listOfflineDrafts(): Promise<OfflineDraft[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as OfflineDraft[]).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueOfflineDraft(params: {
  module: string;
  entityType: string;
  label: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<OfflineDraft> {
  const idempotencyKey =
    params.idempotencyKey ||
    `idem-${params.module}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const draft: OfflineDraft = {
    id: idempotencyKey,
    idempotencyKey,
    module: params.module,
    entityType: params.entityType,
    label: params.label,
    payload: params.payload,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyListeners();
  return draft;
}

export async function updateOfflineDraft(draft: OfflineDraft): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyListeners();
}

export async function removeOfflineDraft(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyListeners();
}

export async function syncPendingOfflineDrafts(): Promise<{
  syncedCount: number;
  failedCount: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, failedCount: 0 };
  }
  const drafts = await listOfflineDrafts();
  const candidates = drafts.filter((d) => d.status === 'pending' || d.status === 'failed');
  let syncedCount = 0;
  let failedCount = 0;

  for (const draft of candidates) {
    const handler = handlers.get(draft.module);
    if (!handler) continue;
    try {
      await updateOfflineDraft({ ...draft, status: 'syncing', errorMessage: undefined });
      await handler(draft);
      await updateOfflineDraft({
        ...draft,
        status: 'synced',
        syncedAt: new Date().toISOString(),
        errorMessage: undefined,
      });
      syncedCount += 1;
    } catch (err) {
      failedCount += 1;
      await updateOfflineDraft({
        ...draft,
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }
  return { syncedCount, failedCount };
}
