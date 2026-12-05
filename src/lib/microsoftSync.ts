// Offline-first synchronisation of one workspace.
// For every record the last version seen in the cloud is remembered ("base"), which tells apart
// changes made here from changes made by others. No clocks are compared and nothing is overwritten blindly.
import { readDocs, writeDoc } from "@/lib/bosData";
import { isConflict, recordFileName, type RecordStore } from "@/lib/cloudStore";
import { storageOwner, type KeyValue } from "@/lib/localVault";
import { canonical, merge3 } from "@/lib/merge";

export interface BaseEntry {
  value: string | null;
  name: string;
  eTag: string;
  id?: string | undefined;
}
export type Base = Record<string, BaseEntry>;

export interface SyncResult {
  /** Changes from the cloud written to this device during this run. */
  applied: number;
  /** Changes waiting in the cloud: they are applied only while the app view is closed. */
  incoming: number;
  /** Local changes that could not be sent yet. */
  pending: number;
}

const baseKey = (workspaceId: string) => `base:${workspaceId}`;

function mergeDoc(base: string | null, local: string | null, remote: string | null): string | null {
  if (local === null) return remote; // edited by someone else after being deleted here: keep it
  if (remote === null) return local;
  try {
    return canonical(merge3(base === null ? undefined : JSON.parse(base), JSON.parse(local), JSON.parse(remote)));
  } catch {
    return local; // plain text records (avatars)
  }
}

export async function pendingCount(storage: Storage, vault: KeyValue, workspaceId: string): Promise<number> {
  const base = (await vault.get<Base>(baseKey(workspaceId))) ?? {};
  const { docs, mayDelete } = readDocs(storage);
  let count = Object.entries(docs).filter(([id, value]) => base[id]?.value !== value).length;
  for (const [id, entry] of Object.entries(base)) if (entry.value !== null && !(id in docs) && mayDelete(id)) count++;
  return count;
}

export async function syncWorkspace(options: {
  store: RecordStore;
  storage: Storage;
  vault: KeyValue;
  workspaceId: string;
  /** True only while bos.html is not running; otherwise it would overwrite incoming data with what it holds in memory. */
  mayApply: () => boolean;
}): Promise<SyncResult> {
  const { store, storage, vault, workspaceId, mayApply } = options;
  const assertOwner = () => {
    if (storageOwner(storage) !== workspaceId) throw new Error("Zmieniono przestrzeń podczas synchronizacji.");
  };
  assertOwner();
  const base = (await vault.get<Base>(baseKey(workspaceId))) ?? {};
  const save = () => vault.set(baseKey(workspaceId), base);

  const entries = await store.list();
  const byName = new Map(Object.entries(base).map(([id, b]) => [b.name, id]));
  const remote = new Map<string, BaseEntry>();
  for (const entry of entries) {
    const known = byName.get(entry.name);
    if (known && base[known]!.eTag === entry.eTag) {
      remote.set(known, base[known]!);
      continue;
    }
    const record = await entry.read();
    // A file under another name for the same key (e.g. an OneDrive conflict copy) is ignored.
    if (!record || recordFileName(record.key) !== entry.name) continue;
    remote.set(record.key, { value: record.value, name: entry.name, eTag: entry.eTag, id: entry.id });
  }
  // Files removed by hand in OneDrive are sent again rather than deleting data here.
  for (const id of Object.keys(base)) if (!remote.has(id)) delete base[id];

  assertOwner();
  const local = readDocs(storage);
  const result: SyncResult = { applied: 0, incoming: 0, pending: 0 };
  let failure: unknown = null;

  for (const id of new Set([...Object.keys(local.docs), ...remote.keys()])) {
    const b = base[id];
    const r = remote.get(id);
    const was = b?.value ?? null;
    let here: string | null = local.docs[id] ?? null;
    if (here === null && was !== null && !local.mayDelete(id)) here = was;
    const there = r ? r.value : was;

    if (here === there) {
      if (r) base[id] = r;
      continue;
    }
    const changedHere = here !== was;
    const changedThere = !!r && there !== was;
    if (changedThere && !mayApply()) {
      result.incoming++;
      continue;
    }
    const merged = changedHere && changedThere ? mergeDoc(was, here, there) : changedThere ? there : here;
    try {
      let next = r;
      if (merged !== there || !r) {
        const name = r?.name ?? recordFileName(id);
        const written = await store.write(name, { key: id, value: merged, changedAt: new Date().toISOString() }, r ? { eTag: r.eTag, id: r.id } : null);
        next = { value: merged, name, eTag: written.eTag, id: written.id };
      }
      if (merged !== here) {
        assertOwner();
        if (!mayApply()) {
          result.incoming++;
          continue;
        }
        writeDoc(storage, id, merged);
        result.applied++;
      }
      base[id] = next!;
      await save();
    } catch (error) {
      if (!isConflict(error)) failure = error; // a conflict is simply retried in the next round
    }
  }
  await save();
  if (failure) throw failure;
  assertOwner();
  result.pending = await pendingCount(storage, vault, workspaceId);
  return result;
}
