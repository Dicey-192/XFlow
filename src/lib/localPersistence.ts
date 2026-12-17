import { createDefaultSettings, createEmptyState } from '../data/defaultState';
import { TimeBlock, XFlowPersistedState, XFlowSettings } from '../types/xflow';

const STORAGE_PREFIX = 'xflow_state_v2:';
const IDB_NAME = 'xflow_local_db';
const IDB_VERSION = 1;
const IDB_STORE = 'workspaces';

export function mergeSettings(raw?: Partial<XFlowSettings>): XFlowSettings {
  const defaults = createDefaultSettings();
  if (!raw) return defaults;

  const mergedAvailability = { ...defaults.availability };
  if (raw.availability) {
    for (const key of Object.keys(defaults.availability) as Array<keyof typeof defaults.availability>) {
      if (raw.availability[key]) {
        mergedAvailability[key] = {
          ...defaults.availability[key],
          ...raw.availability[key],
        };
      }
    }
  }

  return {
    profile: { ...defaults.profile, ...(raw.profile ?? {}) },
    rates: { ...defaults.rates, ...(raw.rates ?? {}) },
    availability: mergedAvailability,
    calendar: { ...defaults.calendar, ...(raw.calendar ?? {}) },
    timeBlocks: { ...defaults.timeBlocks, ...(raw.timeBlocks ?? {}) },
    earnings: { ...defaults.earnings, ...(raw.earnings ?? {}) },
    notifications: { ...defaults.notifications, ...(raw.notifications ?? {}) },
    appearance: { ...defaults.appearance, ...(raw.appearance ?? {}) },
    integrations: { ...defaults.integrations, ...(raw.integrations ?? {}) },
    privacy: { ...defaults.privacy, ...(raw.privacy ?? {}) },
  };
}

export function sanitizeState(raw?: Partial<XFlowPersistedState> | null): XFlowPersistedState {
  if (!raw || !Array.isArray(raw.projects) || !Array.isArray(raw.timeBlocks)) {
    return createEmptyState();
  }
  const cleanBlocks: TimeBlock[] = raw.timeBlocks.map((b) => {
    const copy = { ...b };
    delete copy.isRecurringVirtual;
    return copy;
  });

  return {
    projects: raw.projects.map((p) => ({
      id: p.id,
      name: p.name,
      client: p.client ?? '',
      billingMode: p.billingMode === 'fixed' ? 'fixed' : 'hourly',
      hourlyRate: typeof p.hourlyRate === 'number' ? p.hourlyRate : 0,
      fixedPrice: typeof p.fixedPrice === 'number' ? p.fixedPrice : 0,
      billable: Boolean(p.billable),
      archived: Boolean(p.archived),
    })),
    timeBlocks: cleanBlocks,
    recurringSeries: Array.isArray(raw.recurringSeries) ? raw.recurringSeries : [],
    hiddenCalendarIds: Array.isArray(raw.hiddenCalendarIds) ? raw.hiddenCalendarIds : [],
    monthlyGoal:
      typeof raw.monthlyGoal === 'number' && raw.monthlyGoal >= 0 ? raw.monthlyGoal : 0,
    activeTimer: raw.activeTimer ?? null,
    settings: mergeSettings(raw.settings),
  };
}

export function loadLocalSync(scopeKey: string): XFlowPersistedState {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${scopeKey}`);
    if (!raw) return createEmptyState();
    return sanitizeState(JSON.parse(raw) as Partial<XFlowPersistedState>);
  } catch {
    return createEmptyState();
  }
}

export function hasLocalData(scopeKey: string): boolean {
  try {
    const state = loadLocalSync(scopeKey);
    return (
      state.projects.length > 0 ||
      state.timeBlocks.length > 0 ||
      state.recurringSeries.length > 0 ||
      state.monthlyGoal > 0
    );
  } catch {
    return false;
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function saveLocalWorkspace(scopeKey: string, state: XFlowPersistedState): void {
  const clean = sanitizeState(state);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${scopeKey}`, JSON.stringify(clean));
  } catch {
    // Ignore localStorage quota issues
  }

  void openIdb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(clean, scopeKey);
    } catch {
      // Ignore IndexedDB issues
    }
  });
}

export async function loadLocalAsync(scopeKey: string): Promise<XFlowPersistedState | null> {
  try {
    const lsRaw = localStorage.getItem(`${STORAGE_PREFIX}${scopeKey}`);
    if (lsRaw) {
      return sanitizeState(JSON.parse(lsRaw) as Partial<XFlowPersistedState>);
    }
  } catch {
    // Try IndexedDB fallback below
  }

  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(scopeKey);
      req.onsuccess = () => {
        if (req.result) {
          resolve(sanitizeState(req.result as Partial<XFlowPersistedState>));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}
