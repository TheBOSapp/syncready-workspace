// Offline-first BOS storage sync using only Microsoft Graph JSON files.
// Each browser-storage key has its own remote file and ETag; no database or server is used.
import type { AccountInfo } from "@azure/msal-browser";
import { isSyncedKey, type Workspace } from "@/lib/cloudCore";
import { downloadWorkspaceRecords, ensureWorkspaceStorage, uploadWorkspaceRecord, type DataRecord } from "@/lib/cloudStore";

export type SyncStatus = "local" | "offline" | "syncing" | "synced" | "error";
type SyncMeta = { initialized: boolean; dirty: Record<string, string> };

function metaKey(workspaceId: string): string {
  return `__bos_ms_sync_${encodeURIComponent(workspaceId)}`;
}

function readMeta(workspaceId: string): SyncMeta {
  try {
    const value = JSON.parse(localStorage.getItem(metaKey(workspaceId)) ?? "") as Partial<SyncMeta>;
    return { initialized: !!value.initialized, dirty: value.dirty ?? {} };
  } catch {
    return { initialized: false, dirty: {} };
  }
}

function writeMeta(workspaceId: string, meta: SyncMeta): void {
  localStorage.setItem(metaKey(workspaceId), JSON.stringify(meta));
}

export function markDirty(workspaceId: string, key: string): void {
  if (!isSyncedKey(key)) return;
  const meta = readMeta(workspaceId);
  meta.dirty[key] = new Date().toISOString();
  writeMeta(workspaceId, meta);
}

export function pendingCount(workspaceId: string): number {
  return Object.keys(readMeta(workspaceId).dirty).length;
}

export function clearLocalApplicationData(): void {
  const keys: string[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (isSyncedKey(key)) keys.push(key);
  }
  keys.forEach((key) => localStorage.removeItem(key));
}

/** Pulls remote records, then pushes only locally changed records. */
export async function syncNow(account: AccountInfo, workspace: Workspace): Promise<boolean> {
  await ensureWorkspaceStorage(account, workspace);
  const remote = await downloadWorkspaceRecords(account, workspace);
  let meta = readMeta(workspace.id);
  let changed = false;

  for (const [key, remoteItem] of remote) {
    const latest = readMeta(workspace.id);
    const localChangedAt = latest.dirty[key];
    // A newer offline edit stays local and is pushed below with the new ETag on a later retry.
    if (localChangedAt && localChangedAt >= remoteItem.record.changedAt) continue;
    const desired = remoteItem.record.deleted ? null : remoteItem.record.value;
    if (localStorage.getItem(key) !== desired) {
      if (desired === null) localStorage.removeItem(key);
      else localStorage.setItem(key, desired);
      changed = true;
    }
    if (localChangedAt) {
      delete latest.dirty[key];
      writeMeta(workspace.id, latest);
    }
  }

  // Scanning also catches pre-Microsoft local data and any storage event missed while the app was closed.
  meta = readMeta(workspace.id);
  const scanTime = new Date().toISOString();
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (isSyncedKey(key) && !remote.has(key) && !meta.dirty[key]) meta.dirty[key] = scanTime;
  }
  meta.initialized = true;
  writeMeta(workspace.id, meta);

  const dirtyKeys = Object.keys(readMeta(workspace.id).dirty);
  for (const key of dirtyKeys) {
    const latest = readMeta(workspace.id);
    const changedAt = latest.dirty[key];
    if (!changedAt) continue;
    const value = localStorage.getItem(key);
    const record: DataRecord = { key, value, deleted: value === null, changedAt };
    await uploadWorkspaceRecord(account, workspace, record, remote.get(key)?.eTag ?? null);
    const after = readMeta(workspace.id);
    if (after.dirty[key] === changedAt) delete after.dirty[key];
    writeMeta(workspace.id, after);
  }
  return changed;
}
