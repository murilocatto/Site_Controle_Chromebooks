import { openDB, IDBPDatabase } from 'idb';
import { Assignment, Equipment, HistoryEntry, UndoSnapshot } from '../types';
import { createSeedData } from './seedData';

const DB_NAME = 'anglo-chromecontrol-db';
const DB_VERSION = 1;
const STORE_STATE = 'app_state';
const LEGACY_SESSION_KEY = 'anglo_ti_session_user';
const LEGACY_FALLBACK_KEY = 'anglo_fallback_state';

export interface PersistedAppState {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  undoStack: UndoSnapshot[];
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE);
        }
      },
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
    const db = await getDB();
    await db.delete(STORE_STATE, 'main');
  } catch {
    // Ignore IndexedDB cleanup errors when unavailable
  }
}

export async function loadAppState(): Promise<PersistedAppState> {
  try {
    const db = await getDB();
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
    try {
      const raw = localStorage.getItem(LEGACY_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
        if (parsed && Array.isArray(parsed.equipments)) {
          return {
            equipments: parsed.equipments,
            assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
            history: Array.isArray(parsed.history) ? parsed.history : [],
            undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
          };
        }
      }
    } catch {
      // Corrupt fallback state is discarded safely
    }
    const seed = createSeedData();
    return { ...seed, undoStack: [] };
  }
}

export async function saveAppState(state: PersistedAppState): Promise<void> {
  try {
    const db = await getDB();
    await db.put(STORE_STATE, state, 'main');
  } catch {
    try {
      localStorage.setItem(LEGACY_FALLBACK_KEY, JSON.stringify(state));
    } catch {
      // QuotaExceededError handled without crashing the UI
    }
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
