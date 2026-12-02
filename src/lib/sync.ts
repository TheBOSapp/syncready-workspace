// Two-way sync of the BOS app's browser storage with Lovable Cloud.
// Changes are queued locally (works offline) and sent when online; last write wins per key.
import { supabase } from "@/integrations/supabase/client";

const META = "__bos_sync_meta";
export type SyncStatus = "local" | "offline" | "syncing" | "synced" | "error";

type Meta = { user: string | null; lastPull: string | null; dirty: Record<string, string> };

export function isSyncedKey(key: string | null): key is string {
  return !!key && !key.startsWith("__bos") && !key.startsWith("sb-") && !key.startsWith("supabase");
}

function readMeta(): Meta {
  try {
    const m = JSON.parse(localStorage.getItem(META) ?? "") as Meta;
    if (m && typeof m === "object") return { user: m.user ?? null, lastPull: m.lastPull ?? null, dirty: m.dirty ?? {} };
  } catch {
    /* empty */
  }
  return { user: null, lastPull: null, dirty: {} };
}
function writeMeta(m: Meta) {
  localStorage.setItem(META, JSON.stringify(m));
}

export function markDirty(key: string) {
  if (!isSyncedKey(key)) return;
  const m = readMeta();
  m.dirty[key] = new Date().toISOString();
  writeMeta(m);
}

/** Returns true when remote changes were written to local storage. */
export async function syncNow(userId: string): Promise<boolean> {
  let m = readMeta();
  if (m.user !== userId) {
    // New account on this device: start fresh, but keep local data to upload what the account lacks.
    m = { user: userId, lastPull: null, dirty: {} };
    writeMeta(m);
  }
  const firstSync = m.lastPull === null;
  let changed = false;

  // 1. Pull remote changes.
  let q = supabase.from("sync_items").select("key,value,deleted,updated_at,changed_at").order("updated_at");
  if (m.lastPull) q = q.gt("updated_at", m.lastPull);
  const { data, error } = await q;
  if (error) throw error;
  let newest = m.lastPull;
  const remoteKeys = new Set<string>();
  for (const row of data ?? []) {
    remoteKeys.add(row.key);
    if (!newest || row.updated_at > newest) newest = row.updated_at;
    const localTs = m.dirty[row.key];
    if (localTs && Date.parse(localTs) > Date.parse(row.changed_at)) continue; // local edit is newer
    const cur = localStorage.getItem(row.key);
    if (row.deleted) {
      if (cur !== null) {
        localStorage.removeItem(row.key);
        changed = true;
      }
    } else if (row.value !== null && cur !== row.value) {
      localStorage.setItem(row.key, row.value);
      changed = true;
    }
    delete m.dirty[row.key];
  }
  if (firstSync) {
    const now = new Date().toISOString();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isSyncedKey(k) && !remoteKeys.has(k)) m.dirty[k] = now;
    }
  }
  m.lastPull = newest ?? new Date(0).toISOString();
  writeMeta(m);

  // 2. Push local changes.
  const keys = Object.keys(m.dirty);
  if (keys.length) {
    const rows = keys.map((key) => {
      const value = localStorage.getItem(key);
      return { user_id: userId, key, value, deleted: value === null, changed_at: m.dirty[key] ?? new Date().toISOString() };
    });
    for (let i = 0; i < rows.length; i += 50) {
      const { error: e } = await supabase.from("sync_items").upsert(rows.slice(i, i + 50));
      if (e) throw e;
    }
    const after = readMeta();
    for (const r of rows) if (after.dirty[r.key] === r.changed_at) delete after.dirty[r.key];
    writeMeta(after);
  }
  return changed;
}

export function pendingCount(): number {
  return Object.keys(readMeta().dirty).length;
}
