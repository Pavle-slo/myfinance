// Nizkonivojski dostop do IndexedDB. Vse ostale plasti uporabljajo samo store.js.
//
// Shrambe (object stores):
//   expenses – stroški (ključ: id/UUID, indeks: month)
//   budgets  – zgodovina budgeta: { id, fromMonth: "YYYY-MM", amountCents, ... }
//   incomes  – prihodki (ključ: id/UUID, indeks: month) – od različice 2
//   meta     – nastavitve in podatki naprave (ključ: key)
//
// Vsak sinhronizirani zapis ima: id, createdAt, updatedAt, deleted (tombstone), deviceId.
// Tako lahko pozneje dodamo sinhronizacijo (npr. "zadnji zapis zmaga" po updatedAt)
// brez spremembe sheme.

const DB_NAME = 'myfinance';
const DB_VERSION = 2;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('expenses')) {
        const s = db.createObjectStore('expenses', { keyPath: 'id' });
        s.createIndex('month', 'month');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('budgets')) {
        const s = db.createObjectStore('budgets', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('incomes')) {
        const s = db.createObjectStore('incomes', { keyPath: 'id' });
        s.createIndex('month', 'month');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Če druga stran nadgradi bazo, zapri to povezavo (sicer bi nadgradnjo blokirala).
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Baza je zaklenjena – zapri druge zavihke z aplikacijo.'));
  });
  return dbPromise;
}

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transakcija prekinjena'));
  });
}

export const idb = {
  get: (store, key) => tx(store, 'readonly', (s) => promisify(s.get(key))),
  getAll: (store) => tx(store, 'readonly', (s) => promisify(s.getAll())),
  getAllByIndex: (store, index, value) =>
    tx(store, 'readonly', (s) => promisify(s.index(index).getAll(value))),
  put: (store, value) => tx(store, 'readwrite', (s) => promisify(s.put(value))),
  clear: (store) => tx(store, 'readwrite', (s) => promisify(s.clear())),
  putMany: (store, values) => tx(store, 'readwrite', (s) => Promise.all(values.map((v) => promisify(s.put(v))))),
};

/** Prosi brskalnik za trajno shranjevanje (Safari sicer lahko po daljši neuporabi pobriše podatke). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      return await navigator.storage.persist();
    }
    return true;
  } catch {
    return false;
  }
}
