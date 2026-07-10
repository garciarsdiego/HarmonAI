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

export const deleteRecordingBlob = (key: string) =>
  withStore<undefined>("readwrite", (store) => store.delete(key)).then(() => undefined);
