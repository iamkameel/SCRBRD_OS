/**
 * Where the pad's keys are on this phone (padKey.js says what they are), and forgetting
 * them all. Apart from padKey.js because signing out is in the first download and the
 * signing is not: only the pad signs.
 */
const DB = "scrbrd-pad";
const STORE = "credentials";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** One transaction on the store; resolves with the request's result. */
export async function inStore(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Forget every credential on this device (signing out). */
export async function forgetAllPadCredentials() {
  if (typeof indexedDB === "undefined") return;
  try { await inStore("readwrite", (s) => s.clear()); } catch { /* nothing kept */ }
}
