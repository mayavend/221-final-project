import { MAX_CGM_READINGS, type CgmReading } from "./dexcom";

const DATABASE = "diabetes-tracker-cgm";
const STORE = "dexcom-readings";

function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "timestamp" });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function readCgm() {
  const db = await connect();
  try {
    return await new Promise<CgmReading[]>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function storeCgm(readings: CgmReading[]) {
  const db = await connect();
  try {
    return await new Promise<{ added: number; duplicates: number }>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      let added = 0;
      let duplicates = 0;
      let limitReached = false;
      transaction.oncomplete = () => resolve({ added, duplicates });
      transaction.onabort = () => reject(limitReached
        ? new Error("The workspace would exceed 150,000 sensor readings. Clear the imported history or use a smaller date range.")
        : transaction.error ?? new Error("Could not save your sensor readings."));
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        const existing = new Set(keys.result);
        const pending = readings.filter((reading) => !existing.has(reading.timestamp));
        if (existing.size + pending.length > MAX_CGM_READINGS) {
          limitReached = true;
          transaction.abort();
          return;
        }
        added = pending.length;
        duplicates = readings.length - pending.length;
        for (const reading of pending) store.add(reading);
      };
    });
  } finally {
    db.close();
  }
}

export async function clearCgm() {
  const db = await connect();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not clear imported readings."));
      transaction.objectStore(STORE).clear();
    });
  } finally {
    db.close();
  }
}
