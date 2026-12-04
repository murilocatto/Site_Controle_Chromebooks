import { openDB, IDBPDatabase } from 'idb';
import { Assignment, Equipment, HistoryEntry, ITUser, UndoSnapshot } from '../types';
import { createSeedData } from './seedData';

const DB_NAME = 'anglo-chromecontrol-db';
const DB_VERSION = 1;
const STORE_STATE = 'app_state';
const SESSION_KEY = 'anglo_ti_session_user';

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
    const raw = localStorage.getItem('anglo_fallback_state');
    if (raw) {
      return JSON.parse(raw) as PersistedAppState;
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
    localStorage.setItem('anglo_fallback_state', JSON.stringify(state));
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

export function loadSavedSession(): ITUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as ITUser) : null;
  } catch {
    return null;
  }
}

export function saveSession(user: ITUser | null): void {
  if (!user) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  }
}
