import type { Overlay } from "./kml";

// Las capas importadas pueden pesar varios MB, por eso van en IndexedDB y no en localStorage.
const DB = "rumbo";
const STORE = "overlays";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export const listOverlays = () => tx<Overlay[]>("readonly", (s) => s.getAll() as IDBRequest<Overlay[]>);
export const saveOverlay = (o: Overlay) => tx("readwrite", (s) => s.put(o));
export const deleteOverlay = (id: string) => tx("readwrite", (s) => s.delete(id));
