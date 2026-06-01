import type { SignatureAsset, UsageRecord } from "./types";

const DB_NAME = "pdf-signature-studio";
const DB_VERSION = 1;
const SIGNATURE_STORE = "signatures";
const LOG_STORE = "usageLogs";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase() {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SIGNATURE_STORE)) {
        const store = db.createObjectStore(SIGNATURE_STORE, { keyPath: "id" });
        store.createIndex("signerName", "signerName", { unique: false });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(LOG_STORE)) {
        const store = db.createObjectStore(LOG_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getSignatures() {
  const db = await openDatabase();
  const tx = db.transaction(SIGNATURE_STORE, "readonly");
  const result = await promisifyRequest<SignatureAsset[]>(
    tx.objectStore(SIGNATURE_STORE).getAll(),
  );

  return result.sort((a, b) => a.signerName.localeCompare(b.signerName, "ko"));
}

export async function saveSignature(signature: SignatureAsset) {
  const db = await openDatabase();
  const tx = db.transaction(SIGNATURE_STORE, "readwrite");
  await promisifyRequest(tx.objectStore(SIGNATURE_STORE).put(signature));
}

export async function deleteSignature(id: string) {
  const db = await openDatabase();
  const tx = db.transaction(SIGNATURE_STORE, "readwrite");
  await promisifyRequest(tx.objectStore(SIGNATURE_STORE).delete(id));
}

export async function getUsageLogs() {
  const db = await openDatabase();
  const tx = db.transaction(LOG_STORE, "readonly");
  const result = await promisifyRequest<UsageRecord[]>(
    tx.objectStore(LOG_STORE).getAll(),
  );

  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
}

export async function saveUsageLog(record: UsageRecord) {
  const db = await openDatabase();
  const tx = db.transaction(LOG_STORE, "readwrite");
  await promisifyRequest(tx.objectStore(LOG_STORE).put(record));
}

export async function clearUsageLogs() {
  const db = await openDatabase();
  const tx = db.transaction(LOG_STORE, "readwrite");
  await promisifyRequest(tx.objectStore(LOG_STORE).clear());
}
