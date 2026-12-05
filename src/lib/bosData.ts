// Translates the storage of public/bos.html into shareable records and back.
// Only known BOS keys are ever read: nothing else on this origin (tokens, other sites) can reach the cloud.
//   biz/<id>  one business (S.biz), taken from `awlist`; who is looking at it (role, panel…) stays on the device
//   acc/<id>  one in-app account from `awacc`
//   kv/<key>  avatars (`bosav|…`) and snoozed reminders (`awsnz:…`)
import { canonical } from "@/lib/merge";

export type Docs = Record<string, string>;

const STATE = "awbos1";
const LIST = "awlist";
const ACCOUNTS = "awacc";
const LIST_LIMIT = 500; // bos.html keeps at most this many businesses and silently drops older ones

const isSharedKey = (key: string) => key.startsWith("bosav|") || key.startsWith("awsnz:");

/** Every key that belongs to one workspace and is swapped when the workspace changes. */
export function isWorkspaceKey(key: string | null): key is string {
  if (!key) return false;
  return [STATE, `${STATE}:t`, LIST, ACCOUNTS, "__bosPrj"].includes(key) || isSharedKey(key) || key.startsWith("bos:");
}

/** Keys whose change should start a synchronisation. */
export function isDataKey(key: string | null): key is string {
  return !!key && (key === STATE || key === LIST || key === ACCOUNTS || isSharedKey(key));
}

export function storageKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

type Biz = { id?: number | string; biz?: unknown; setup?: boolean; mode?: string; [key: string]: unknown };
type Account = { id: string; last?: unknown; [key: string]: unknown };
type Accounts = { list: Account[]; last?: unknown };

function parse<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

const shareable = (b: Biz) => !!b && !!b.biz && b.id !== undefined && b.id !== null && b.mode !== "demo";

export function readDocs(storage: Storage): { docs: Docs; mayDelete: (docId: string) => boolean } {
  const docs: Docs = {};
  const list = parse<Biz[]>(storage, LIST);
  const state = parse<Biz>(storage, STATE);
  for (const entry of Array.isArray(list) ? list : []) {
    if (!shareable(entry)) continue;
    // `awbos1` is written first, so it is the fresher copy of the open business.
    const current = state && shareable(state) && String(state.id) === String(entry.id) ? state : entry;
    docs[`biz/${entry.id}`] = canonical({ id: current.id, biz: current.biz, setup: !!current.setup });
  }
  const accounts = parse<Accounts>(storage, ACCOUNTS);
  for (const account of accounts?.list ?? []) {
    const { last: _last, ...shared } = account;
    docs[`acc/${account.id}`] = canonical(shared);
  }
  for (const key of storageKeys(storage)) if (isSharedKey(key)) docs[`kv/${key}`] = storage.getItem(key) ?? "";

  // A record is deleted in the cloud only when its absence here can be trusted.
  const mayDelete = (docId: string) => {
    if (docId.startsWith("biz/")) return Array.isArray(list) && list.length < LIST_LIMIT;
    if (docId.startsWith("acc/")) return Array.isArray(accounts?.list);
    return docId.startsWith("kv/");
  };
  return { docs, mayDelete };
}

export function writeDoc(storage: Storage, docId: string, value: string | null): void {
  const slash = docId.indexOf("/");
  const kind = docId.slice(0, slash);
  const name = docId.slice(slash + 1);
  if (kind === "kv") {
    if (!isSharedKey(name)) return;
    if (value === null) storage.removeItem(name);
    else storage.setItem(name, value);
    return;
  }
  if (kind === "acc") {
    const accounts = parse<Accounts>(storage, ACCOUNTS) ?? { list: [], last: null };
    const at = accounts.list.findIndex((a) => String(a.id) === name);
    if (value === null) {
      if (at >= 0) accounts.list.splice(at, 1);
    } else {
      const next = JSON.parse(value) as Account;
      const old = accounts.list[at];
      if (old?.last !== undefined) next.last = old.last;
      if (at >= 0) accounts.list[at] = next;
      else accounts.list.push(next);
    }
    storage.setItem(ACCOUNTS, JSON.stringify(accounts));
    return;
  }
  if (kind !== "biz") return;
  const list = parse<Biz[]>(storage, LIST) ?? [];
  const state = parse<Biz>(storage, STATE);
  const at = list.findIndex((b) => String(b.id) === name);
  const open = state && String(state.id) === name && state.mode !== "demo";
  if (value === null) {
    if (at >= 0) list.splice(at, 1);
    if (open) storage.removeItem(STATE);
  } else {
    const next = JSON.parse(value) as { id: number | string; biz: unknown; setup: boolean };
    if (at >= 0) list[at] = { ...list[at], biz: next.biz, setup: next.setup };
    else list.push({ mode: "own", biz: next.biz, setup: next.setup, id: next.id, role: null, panel: "fin" });
    if (open) storage.setItem(STATE, JSON.stringify({ ...state, biz: next.biz, setup: next.setup }));
  }
  storage.setItem(LIST, JSON.stringify(list));
}

export function listBusinesses(storage: Storage): { docId: string; name: string; value: string }[] {
  return Object.entries(readDocs(storage).docs)
    .filter(([id]) => id.startsWith("biz/"))
    .map(([docId, value]) => ({ docId, value, name: (JSON.parse(value) as { biz: { name?: string } }).biz.name ?? "Firma bez nazwy" }));
}
