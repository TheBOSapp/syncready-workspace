// Keeps every workspace (personal account, each company, local mode) separate on this device.
// bos.html always reads the same localStorage keys, so the inactive workspaces are parked in IndexedDB.
// Call switchStorage only while the app iframe is not mounted.
import { isWorkspaceKey, storageKeys } from "@/lib/bosData";
import { LOCAL_WORKSPACE_ID } from "@/lib/cloudCore";

export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export const OWNER_KEY = "__bos_ws";
const PENDING = "pending:";
const NOBODY = "none";

export function idbStore(): KeyValue {
  let opened: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("the-bos", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("kv");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        opened = null;
        reject(new Error("Przeglądarka nie pozwala zapisać danych (tryb prywatny?)."));
      };
    }));
  const run = async <T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const database = await db();
    return new Promise<T>((resolve, reject) => {
      const tx = database.transaction("kv", mode);
      const request = act(tx.objectStore("kv"));
      tx.oncomplete = () => resolve(request.result as T);
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("Błąd zapisu na urządzeniu."));
    });
  };
  return {
    get: <T>(key: string) => run<T | undefined>("readonly", (s) => s.get(key)),
    set: async (key, value) => void (await run("readwrite", (s) => s.put(value, key))),
  };
}

export function memoryStore(): KeyValue {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(map.get(key)) as T | undefined,
    set: async (key, value) => void map.set(key, structuredClone(value)),
  };
}

export function storageOwner(storage: Storage): string {
  return storage.getItem(OWNER_KEY) ?? LOCAL_WORKSPACE_ID;
}

const stashKey = (id: string) => `stash:${id}`;

const clearWorkspaceKeys = (storage: Storage) => {
  for (const key of storageKeys(storage)) if (isWorkspaceKey(key)) storage.removeItem(key);
};

export async function switchStorage(storage: Storage, vault: KeyValue, target: string): Promise<void> {
  const owner = storageOwner(storage);
  // After an interrupted or failed restore the storage holds nothing worth keeping:
  // whoever was there before is already parked.
  const disposable = owner === NOBODY || owner.startsWith(PENDING);
  if (!disposable) {
    if (owner === target) {
      storage.setItem(OWNER_KEY, target);
      return;
    }
    // Data made before the first sign-in moves into the personal account instead of seeming to vanish.
    if (owner === LOCAL_WORKSPACE_ID && target.startsWith("personal:") && !(await vault.get(stashKey(target)))) {
      storage.setItem(OWNER_KEY, target);
      await vault.set(stashKey(LOCAL_WORKSPACE_ID), {});
      return;
    }
    const current: Record<string, string> = {};
    for (const key of storageKeys(storage)) if (isWorkspaceKey(key)) current[key] = storage.getItem(key)!;
    await vault.set(stashKey(owner), current);
  }
  const next = (await vault.get<Record<string, string>>(stashKey(target))) ?? {};
  storage.setItem(OWNER_KEY, PENDING + target);
  clearWorkspaceKeys(storage);
  try {
    for (const [key, value] of Object.entries(next)) storage.setItem(key, value);
  } catch {
    clearWorkspaceKeys(storage);
    storage.setItem(OWNER_KEY, NOBODY);
    throw new Error("Brak miejsca w pamięci przeglądarki, aby otworzyć tę przestrzeń. Zwolnij miejsce na urządzeniu.");
  }
  storage.setItem(OWNER_KEY, target);
}
