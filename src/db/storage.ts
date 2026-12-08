import { openDB, IDBPDatabase } from 'idb';
import { Assignment, Equipment, HistoryEntry, UndoSnapshot } from '../types';
import { createSeedData } from './seedData';

const DB_NAME = 'anglo-chromecontrol-db';
const DB_VERSION = 2;
export const STORE_STATE = 'app_state';
export const STORE_SYNC_QUEUE = 'sync_queue';
export const REMOTE_CACHE_KEY = 'remote_metadata_cache';
const LEGACY_SESSION_KEY = 'anglo_ti_session_user';
const LEGACY_FALLBACK_KEY = 'anglo_fallback_state';

export interface PersistedAppState {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  undoStack: UndoSnapshot[];
}

let dbPromise: Promise<IDBPDatabase> | null = null;

export function getAppDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE);
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
          db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export function clearLegacyLocalSession(): void {
  try {
    localStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

export async function clearLocalCacheOnLogout(): Promise<void> {
  clearLegacyLocalSession();
  try {
    localStorage.removeItem(LEGACY_FALLBACK_KEY);
  } catch {
    // Ignore storage access errors
  }
  try {
    const db = await getAppDB();
    await db.delete(STORE_STATE, 'main');
    await db.delete(STORE_STATE, REMOTE_CACHE_KEY);
    if (db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
      await db.clear(STORE_SYNC_QUEUE);
    }
  } catch {
    // Ignore IndexedDB cleanup errors when unavailable
  }
}

export async function loadAppState(): Promise<PersistedAppState> {
  try {
    const db = await getAppDB();
    const saved = await db.get(STORE_STATE, 'main');
    if (saved && Array.isArray(saved.equipments)) {
      return {
        equipments: saved.equipments,
        assignments: saved.assignments ?? [],
        history: saved.history ?? [],
        undoStack: saved.undoStack ?? [],
      };
    }
    const seed = createSeedData();
    const initial: PersistedAppState = {
      ...seed,
      undoStack: [],
    };
    await db.put(STORE_STATE, initial, 'main');
    return initial;
  } catch {
    const seed = createSeedData();
    return { ...seed, undoStack: [] };
  }
}

export async function saveAppState(state: PersistedAppState): Promise<void> {
  try {
    const db = await getAppDB();
    await db.put(STORE_STATE, state, 'main');
  } catch {
    // IndexedDB unavailable or QuotaExceededError handled without persisting PII/media in localStorage
  }
}

export async function saveRemoteMetadataCache(
  state: Pick<PersistedAppState, 'equipments' | 'assignments' | 'history'>
): Promise<void> {
  const sanitizedAssignments = state.assignments.map((asg) => ({
    ...asg,
    photoDataUrl: null,
    signatureDataUrl: null,
    returnSignatureDataUrl: null,
  }));
  const payload: PersistedAppState = {
    equipments: state.equipments,
    assignments: sanitizedAssignments,
    history: state.history,
    undoStack: [],
  };
  try {
    const db = await getAppDB();
    await db.put(STORE_STATE, payload, REMOTE_CACHE_KEY);
  } catch {
    // Ignore IndexedDB errors when unavailable
  }
}

export async function loadRemoteMetadataCache(): Promise<PersistedAppState | null> {
  try {
    const db = await getAppDB();
    const saved = await db.get(STORE_STATE, REMOTE_CACHE_KEY);
    if (saved && Array.isArray(saved.equipments)) {
      return {
        equipments: saved.equipments,
        assignments: Array.isArray(saved.assignments) ? saved.assignments : [],
        history: Array.isArray(saved.history) ? saved.history : [],
        undoStack: [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function resetToSeedData(): Promise<PersistedAppState> {
  const seed = createSeedData();
  const next: PersistedAppState = { ...seed, undoStack: [] };
  await saveAppState(next);
  return next;
}

export async function clearAllData(): Promise<PersistedAppState> {
  const empty: PersistedAppState = {
    equipments: [],
    assignments: [],
    history: [],
    undoStack: [],
  };
  await saveAppState(empty);
  return empty;
}
