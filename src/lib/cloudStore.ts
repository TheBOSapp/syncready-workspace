import type { AccountInfo } from "@azure/msal-browser";
import {
  assertCloudOrganization,
  createProfile,
  normalizeProfile,
  pairingCodeError,
  storageFileName,
  type Organization,
  type UserProfile,
  type Workspace,
} from "@/lib/cloudCore";
import { graphJson, graphRequest, LOGIN_SCOPES, MicrosoftGraphError, SHAREPOINT_SCOPES } from "@/lib/microsoft";

export interface DriveItem {
  id: string;
  name: string;
  eTag?: string;
  folder?: Record<string, unknown>;
  parentReference?: { driveId?: string };
  webUrl?: string;
}

interface StoredProfile {
  profile: UserProfile;
  eTag: string | null;
}

export interface DataRecord {
  key: string;
  value: string | null;
  deleted: boolean;
  changedAt: string;
}

interface RemoteRecord {
  record: DataRecord;
  eTag: string | null;
}

const PROFILE_PATH = "/me/drive/special/approot:/user-profile.json";
const DATA_FOLDER = "data";
const ORG_DATA_FOLDER = ".the-bos-data";

async function readJsonItem<T>(account: AccountInfo, path: string): Promise<{ value: T; eTag: string | null } | null> {
  try {
    const metadata = await graphJson<DriveItem>(account, path);
    const response = await graphRequest(account, `${path}:/content`);
    return { value: JSON.parse(await response.text()) as T, eTag: metadata.eTag ?? null };
  } catch (error) {
    if (error instanceof MicrosoftGraphError && error.status === 404) return null;
    throw error;
  }
}

async function writeJsonItem<T>(account: AccountInfo, path: string, value: T, eTag: string | null): Promise<string | null> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (eTag) headers.set("If-Match", eTag);
  else headers.set("If-None-Match", "*");
  const result = await graphJson<DriveItem>(account, `${path}:/content`, {
    method: "PUT",
    headers,
    body: JSON.stringify(value),
  });
  return result.eTag ?? null;
}

export async function loadProfile(account: AccountInfo, deviceId: string, deviceName: string): Promise<StoredProfile & { trusted: boolean }> {
  const stored = await readJsonItem<unknown>(account, PROFILE_PATH);
  if (!stored) {
    const profile = createProfile(deviceId, deviceName);
    const eTag = await writeJsonItem(account, PROFILE_PATH, profile, null);
    return { profile, eTag, trusted: true };
  }
  const profile = normalizeProfile(stored.value);
  return { profile, eTag: stored.eTag, trusted: profile.trustedDevices.some((device) => device.id === deviceId) };
}

export async function saveProfile(account: AccountInfo, profile: UserProfile, eTag: string | null): Promise<string | null> {
  return writeJsonItem(account, PROFILE_PATH, profile, eTag);
}

export async function pairNewDevice(
  account: AccountInfo,
  deviceId: string,
  deviceName: string,
  enteredCode: string,
): Promise<StoredProfile> {
  const stored = await readJsonItem<unknown>(account, PROFILE_PATH);
  if (!stored) throw new Error("Nie znaleziono profilu. Zaloguj się ponownie.");
  const profile = normalizeProfile(stored.value);
  const error = pairingCodeError(profile, enteredCode);
  if (error) throw new Error(error);
  const now = new Date().toISOString();
  profile.trustedDevices = [...profile.trustedDevices.filter((device) => device.id !== deviceId), { id: deviceId, name: deviceName, addedAt: now, lastSeenAt: now }];
  profile.devicePairingCode = null;
  const eTag = await writeJsonItem(account, PROFILE_PATH, profile, stored.eTag);
  return { profile, eTag };
}

function personalDataPath(): string {
  return `/me/drive/special/approot:/${DATA_FOLDER}`;
}

function organizationDataPath(workspace: Workspace): string {
  if (!workspace.organization) throw new Error("Brak wybranej firmy.");
  assertCloudOrganization(workspace.organization);
  return `/drives/${encodeURIComponent(workspace.organization.driveId!)}/items/${encodeURIComponent(workspace.organization.folderId!)}:/${ORG_DATA_FOLDER}`;
}

function dataPath(workspace: Workspace): string {
  return workspace.organization ? organizationDataPath(workspace) : personalDataPath();
}

async function ensureFolder(account: AccountInfo, parentPath: string, name: string): Promise<void> {
  try {
    await graphJson(account, `${parentPath}/children`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
    });
  } catch (error) {
    if (!(error instanceof MicrosoftGraphError && error.status === 409)) throw error;
  }
}

export async function ensureWorkspaceStorage(account: AccountInfo, workspace: Workspace): Promise<void> {
  if (workspace.organization) {
    assertCloudOrganization(workspace.organization);
    await ensureFolder(
      account,
      `/drives/${encodeURIComponent(workspace.organization.driveId!)}/items/${encodeURIComponent(workspace.organization.folderId!)}`,
      ORG_DATA_FOLDER,
    );
  } else {
    await ensureFolder(account, "/me/drive/special/approot", DATA_FOLDER);
  }
}

export async function downloadWorkspaceRecords(account: AccountInfo, workspace: Workspace): Promise<Map<string, RemoteRecord>> {
  const records = new Map<string, RemoteRecord>();
  let next: string | null = `${dataPath(workspace)}:/children?$select=id,name,eTag,parentReference&$top=200`;
  while (next) {
    const page: { value: DriveItem[]; "@odata.nextLink"?: string } = await graphJson<{ value: DriveItem[]; "@odata.nextLink"?: string }>(account, next);
    for (const item of page.value) {
      if (!item.name.endsWith(".json")) continue;
      try {
        const stored = await readJsonItem<DataRecord>(account, `${dataPath(workspace)}:/${encodeURIComponent(item.name)}`);
        if (stored && typeof stored.value.key === "string" && typeof stored.value.changedAt === "string") {
          records.set(stored.value.key, { record: stored.value, eTag: stored.eTag ?? item.eTag ?? null });
        }
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }
    next = page["@odata.nextLink"] ?? null;
  }
  return records;
}

export async function uploadWorkspaceRecord(
  account: AccountInfo,
  workspace: Workspace,
  record: DataRecord,
  eTag: string | null,
): Promise<void> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (eTag) headers.set("If-Match", eTag);
  else headers.set("If-None-Match", "*");
  await graphJson(account, `${dataPath(workspace)}:/${encodeURIComponent(storageFileName(record.key))}:/content`, {
    method: "PUT",
    headers,
    body: JSON.stringify(record),
  });
}

export async function listOneDriveFolders(account: AccountInfo, folderId?: string): Promise<DriveItem[]> {
  const path = folderId ? `/me/drive/items/${encodeURIComponent(folderId)}/children` : "/me/drive/root/children";
  const result = await graphJson<{ value: DriveItem[] }>(account, `${path}?$select=id,name,folder,parentReference&$top=200`);
  return result.value.filter((item) => !!item.folder);
}

export async function resolveOneDriveShare(account: AccountInfo, shareUrl: string): Promise<DriveItem> {
  const encoded = `u!${btoa(shareUrl).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "")}`;
  return graphJson<DriveItem>(account, `/shares/${encoded}/driveItem`);
}

export async function getDriveItem(account: AccountInfo, driveId: string, itemId: string): Promise<DriveItem> {
  return graphJson<DriveItem>(account, `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`);
}

export async function getOneDriveRoot(account: AccountInfo): Promise<DriveItem> {
  return graphJson<DriveItem>(account, "/me/drive/root?$select=id,name,parentReference");
}

export async function searchSharePointSites(account: AccountInfo, query: string): Promise<{ id: string; name: string; webUrl?: string }[]> {
  const result = await graphJson<{ value: { id: string; name: string; webUrl?: string }[] }>(
    account,
    `/sites?search=${encodeURIComponent(query || "*")}&$select=id,name,webUrl&$top=30`,
    {},
    SHAREPOINT_SCOPES,
  );
  return result.value;
}

export async function listSiteDrives(account: AccountInfo, siteId: string): Promise<{ id: string; name: string }[]> {
  const result = await graphJson<{ value: { id: string; name: string }[] }>(account, `/sites/${encodeURIComponent(siteId)}/drives`, {}, SHAREPOINT_SCOPES);
  return result.value;
}

export async function getDriveRoot(account: AccountInfo, driveId: string): Promise<DriveItem> {
  return graphJson<DriveItem>(account, `/drives/${encodeURIComponent(driveId)}/root?$select=id,name,parentReference`, {}, SHAREPOINT_SCOPES);
}

export async function createOrganizationFolder(
  account: AccountInfo,
  driveId: string,
  parentId: string,
  organizationName: string,
  organizationId: string,
  sharepoint = false,
): Promise<DriveItem> {
  return graphJson<DriveItem>(
    account,
    `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(parentId)}/children`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `The BOS — ${organizationName} — ${organizationId.slice(0, 8)}`,
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail",
      }),
    },
    sharepoint ? SHAREPOINT_SCOPES : LOGIN_SCOPES,
  );
}

export async function verifyOrganizationAccess(account: AccountInfo, organization: Organization): Promise<void> {
  assertCloudOrganization(organization);
  await getDriveItem(account, organization.driveId!, organization.folderId!);
}
