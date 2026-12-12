// Tiny IndexedDB wrapper for saved takes (audio + settings + score).

const DB = 'riffscore', STORE = 'takes';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
  });
}

export const saveTake = (take) => tx('readwrite', (s) => s.put(take));
export const getTake = (id) => tx('readonly', (s) => s.get(id));
export const deleteTake = (id) => tx('readwrite', (s) => s.delete(id));
export async function listTakes() {
  const all = (await tx('readonly', (s) => s.getAll())) || [];
  return all.sort((a, b) => b.updated - a.updated);
}

/** Delete the whole library from this device. */
export async function deleteLibrary() {
  if (dbp) { (await dbp).close(); dbp = null; }
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve(); // finishes once other tabs close
  });
}
