import type { StateStorage } from "zustand/middleware";

const DATABASE_NAME = "harmonic-desk-projects";
const STORE_NAME = "state";
const DATABASE_VERSION = 1;

const canUseIndexedDb = () => typeof indexedDB !== "undefined";

const local = () => typeof localStorage === "undefined" ? null : localStorage;

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Could not open project storage."));
});

const read = async (name: string) => {
  const database = await openDatabase();
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(name);
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error("Could not read project storage."));
    });
  } finally {
    database.close();
  }
};

const write = async (name: string, value: string | null) => {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const store = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
      const request = value === null ? store.delete(name) : store.put(value, name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error("Could not write project storage."));
    });
  } finally {
    database.close();
  }
};

/**
 * IndexedDB-backed Zustand storage. Existing localStorage data is copied on
 * first read; localStorage remains a safe fallback for private-mode browsers.
 */
export const studioStateStorage: StateStorage = {
  getItem: (name) => {
    if (!canUseIndexedDb()) return local()?.getItem(name) ?? null;
    return read(name).then(async (stored) => {
      if (stored !== null) return stored;
      const legacy = local()?.getItem(name) ?? null;
      if (legacy === null) return null;
      try {
        await write(name, legacy);
        local()?.removeItem(name);
      } catch {
        // Retain the legacy copy until IndexedDB becomes available again.
      }
      return legacy;
    }).catch(() => local()?.getItem(name) ?? null);
  },
  setItem: (name, value) => {
    if (!canUseIndexedDb()) {
      local()?.setItem(name, value);
      return;
    }
    return write(name, value).catch(() => local()?.setItem(name, value));
  },
  removeItem: (name) => {
    if (!canUseIndexedDb()) {
      local()?.removeItem(name);
      return;
    }
    return write(name, null).catch(() => local()?.removeItem(name));
  },
};
