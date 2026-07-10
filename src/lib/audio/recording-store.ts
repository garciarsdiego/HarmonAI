import type { RecordingClip } from "@/lib/music/types";

const DATABASE_NAME = "harmonic-desk-recordings";
const STORE_NAME = "clips";
const DATABASE_VERSION = 1;

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (typeof indexedDB === "undefined") {
    reject(new Error("Persistent recording storage is unavailable in this browser."));
    return;
  }
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Could not open recording storage."));
});

const withStore = async <T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
) => {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Recording storage operation failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Recording storage transaction was aborted."));
    });
  } finally {
    database.close();
  }
};

export const saveRecordingBlob = (key: string, blob: Blob) =>
  withStore<IDBValidKey>("readwrite", (store) => store.put(blob, key)).then(() => undefined);

export const getRecordingBlob = (key: string) =>
  withStore<Blob | undefined>("readonly", (store) => store.get(key));

export const hasRecordingBlob = async (key: string) => Boolean(await getRecordingBlob(key));

export const deleteRecordingBlob = (key: string) =>
  withStore<undefined>("readwrite", (store) => store.delete(key)).then(() => undefined);

/**
 * Detects metadata that cannot be played in this browser. File and share
 * imports deliberately omit those entries, while this helper keeps future
 * persistence migrations from presenting stale local metadata as a take.
 */
export const findMissingRecordingBlobs = async (clips: readonly RecordingClip[]) => {
  const results = await Promise.all(clips.map(async (clip) => ({ clip, exists: await hasRecordingBlob(clip.blobKey) })));
  return results.filter((result) => !result.exists).map((result) => result.clip);
};

/**
 * Returns only string keys which are safe for this store to own and no longer
 * occur in project metadata. Non-string/empty keys are deliberately retained:
 * they may belong to a legacy or future storage migration.
 */
export const selectOrphanedRecordingBlobKeys = (
  storedKeys: Iterable<IDBValidKey>,
  referencedBlobKeys: Iterable<string>,
) => {
  const referenced = new Set(
    Array.from(referencedBlobKeys).filter((key) => typeof key === "string" && key.trim().length > 0),
  );
  return Array.from(storedKeys).filter((key): key is string =>
    typeof key === "string" && key.trim().length > 0 && !referenced.has(key),
  );
};

/**
 * Removes blobs which no project metadata still references. Discovery and
 * deletion intentionally happen in one read-write transaction, so the store
 * cannot be partially swept when a delete request fails.
 */
export const deleteOrphanedRecordingBlobs = async (referencedBlobKeys: Iterable<string>) => {
  const referenced = Array.from(referencedBlobKeys);
  const database = await openDatabase();
  try {
    return await new Promise<string[]>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      let orphaned: string[] = [];
      const keysRequest = store.getAllKeys();

      keysRequest.onsuccess = () => {
        orphaned = selectOrphanedRecordingBlobKeys(keysRequest.result, referenced);
        try {
          orphaned.forEach((key) => store.delete(key));
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      };
      keysRequest.onerror = () => reject(keysRequest.error ?? new Error("Could not enumerate recording blobs."));
      transaction.oncomplete = () => resolve(orphaned);
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clean recording storage."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Recording storage cleanup was aborted."));
    });
  } finally {
    database.close();
  }
};
