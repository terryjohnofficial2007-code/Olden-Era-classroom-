import { EncryptedEnvelope } from '../types/classroom';

const DB_NAME = 'olden_era_e2ee_session_v1';
const STORE_NAME = 'chat_sessions';
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_STORED_ROOM_ENVELOPES = 500;
const MAX_STORED_OUTGOING = 40;

export interface PersistedEncryptedChatEnvelope {
  id: string;
  scopeId: string;
  senderId: string;
  timestamp: number;
  envelope: EncryptedEnvelope;
}

export interface PersistedQueuedOutgoingMessage {
  id: string;
  scopeId: string;
  timestamp: number;
  envelope: EncryptedEnvelope;
}

export interface E2eeSessionSnapshot {
  sessionKey: string;
  roomCode: string;
  clientSessionId: string;
  selfId: string | null;
  knownSelfIds: string[];
  identityPrivateKey?: CryptoKey;
  identityPublicKey?: CryptoKey;
  identityPublicKeyJwk?: JsonWebKey;
  roomKey?: CryptoKey;
  roomEnvelopes: PersistedEncryptedChatEnvelope[];
  queuedOutgoing: PersistedQueuedOutgoingMessage[];
  chatVault?: EncryptedEnvelope | null;
  dmVault: EncryptedEnvelope | null;
  updatedAt: number;
  expiresAt: number;
}

export type E2eeSessionPatch = Partial<
  Omit<E2eeSessionSnapshot, 'sessionKey' | 'roomCode' | 'clientSessionId' | 'expiresAt'>
>;

const memoryFallbackStore = new Map<string, E2eeSessionSnapshot>();
const writeQueues = new Map<string, Promise<void>>();

export function buildSessionStorageKey(roomCode: string, clientSessionId: string): string {
  return `${roomCode.trim().toLowerCase()}::${clientSessionId.trim()}`;
}

function isIndexedDbAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'sessionKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readRawFromDb(db: IDBDatabase, sessionKey: string): Promise<E2eeSessionSnapshot | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(sessionKey);
      req.onsuccess = () => {
        resolve((req.result as E2eeSessionSnapshot | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeRawToDb(db: IDBDatabase, record: E2eeSessionSnapshot): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function deleteRawFromDb(db: IDBDatabase, sessionKey: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(sessionKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function pruneExpiredFromDb(db: IDBDatabase, now: number): void {
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const val = cursor.value as Partial<E2eeSessionSnapshot> | undefined;
      if (!val || typeof val.expiresAt !== 'number' || val.expiresAt <= now) {
        cursor.delete();
      }
      cursor.continue();
    };
  } catch {
    // Ignore background cleanup errors
  }
}

function createEmptySnapshot(
  sessionKey: string,
  roomCode: string,
  clientSessionId: string,
  now: number,
): E2eeSessionSnapshot {
  return {
    sessionKey,
    roomCode: roomCode.trim().toLowerCase(),
    clientSessionId,
    selfId: null,
    knownSelfIds: [],
    roomEnvelopes: [],
    queuedOutgoing: [],
    chatVault: null,
    dmVault: null,
    updatedAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

function sanitizeEnvelopes(
  list: PersistedEncryptedChatEnvelope[],
): PersistedEncryptedChatEnvelope[] {
  const byId = new Map<string, PersistedEncryptedChatEnvelope>();
  for (const item of list) {
    if (
      item &&
      typeof item.id === 'string' &&
      typeof item.scopeId === 'string' &&
      typeof item.timestamp === 'number' &&
      item.envelope &&
      typeof item.envelope.iv === 'string' &&
      typeof item.envelope.ciphertext === 'string'
    ) {
      byId.set(item.id, item);
    }
  }
  const sorted = Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
  return sorted.slice(-MAX_STORED_ROOM_ENVELOPES);
}

function sanitizeQueued(
  list: PersistedQueuedOutgoingMessage[],
): PersistedQueuedOutgoingMessage[] {
  const byId = new Map<string, PersistedQueuedOutgoingMessage>();
  for (const item of list) {
    if (
      item &&
      typeof item.id === 'string' &&
      typeof item.scopeId === 'string' &&
      typeof item.timestamp === 'number' &&
      item.envelope &&
      typeof item.envelope.iv === 'string' &&
      typeof item.envelope.ciphertext === 'string'
    ) {
      byId.set(item.id, item);
    }
  }
  const sorted = Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
  return sorted.slice(-MAX_STORED_OUTGOING);
}

export async function loadE2eeSessionSnapshot(
  roomCode: string,
  clientSessionId: string,
): Promise<E2eeSessionSnapshot | null> {
  const sessionKey = buildSessionStorageKey(roomCode, clientSessionId);
  const now = Date.now();

  const mem = memoryFallbackStore.get(sessionKey);
  const db = await openDatabase();
  if (!db) {
    if (!mem || mem.expiresAt <= now) {
      memoryFallbackStore.delete(sessionKey);
      return null;
    }
    return mem;
  }

  try {
    pruneExpiredFromDb(db, now);
    const record = await readRawFromDb(db, sessionKey);
    if (!record || record.expiresAt <= now) {
      if (record) await deleteRawFromDb(db, sessionKey);
      memoryFallbackStore.delete(sessionKey);
      return null;
    }
    memoryFallbackStore.set(sessionKey, record);
    return record;
  } finally {
    db.close();
  }
}

export function patchE2eeSessionSnapshot(
  roomCode: string,
  clientSessionId: string,
  buildPatch: (current: E2eeSessionSnapshot) => E2eeSessionPatch,
): Promise<void> {
  const sessionKey = buildSessionStorageKey(roomCode, clientSessionId);
  const prev = writeQueues.get(sessionKey) ?? Promise.resolve();

  const next = prev
    .then(async () => {
      const now = Date.now();
      const db = await openDatabase();
      try {
        let base: E2eeSessionSnapshot | null = memoryFallbackStore.get(sessionKey) ?? null;
        if (db) {
          const fromDb = await readRawFromDb(db, sessionKey);
          if (fromDb && fromDb.expiresAt > now) {
            base = fromDb;
          }
        }
        if (!base || base.expiresAt <= now) {
          base = createEmptySnapshot(sessionKey, roomCode, clientSessionId, now);
        }

        const patch = buildPatch(base);
        const merged: E2eeSessionSnapshot = {
          ...base,
          ...patch,
          sessionKey,
          roomCode: roomCode.trim().toLowerCase(),
          clientSessionId,
          knownSelfIds: Array.from(
            new Set(patch.knownSelfIds ?? base.knownSelfIds),
          ).slice(-12),
          roomEnvelopes: sanitizeEnvelopes(patch.roomEnvelopes ?? base.roomEnvelopes),
          queuedOutgoing: sanitizeQueued(patch.queuedOutgoing ?? base.queuedOutgoing),
          updatedAt: now,
          expiresAt: now + SESSION_TTL_MS,
        };

        memoryFallbackStore.set(sessionKey, merged);
        if (db) {
          await writeRawToDb(db, merged);
        }
      } finally {
        db?.close();
      }
    })
    .catch(() => {
      // Never block live classroom signaling on cache write errors
    });

  writeQueues.set(sessionKey, next);
  return next;
}

export async function clearE2eeSessionSnapshot(
  roomCode: string,
  clientSessionId: string,
): Promise<void> {
  const sessionKey = buildSessionStorageKey(roomCode, clientSessionId);
  const prev = writeQueues.get(sessionKey) ?? Promise.resolve();
  const next = prev
    .then(async () => {
      memoryFallbackStore.delete(sessionKey);
      const db = await openDatabase();
      if (!db) return;
      try {
        await deleteRawFromDb(db, sessionKey);
      } finally {
        db.close();
      }
    })
    .catch(() => {
      // Ignore cleanup failures
    });
  writeQueues.set(sessionKey, next);
  await next;
}
