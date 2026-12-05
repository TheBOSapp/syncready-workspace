// Files on OneDrive / SharePoint (Microsoft Graph) or on a company's own server.
// Every write names the version it replaces (ETag), so nobody's change is silently overwritten.
import type { AccountInfo } from "@azure/msal-browser";
import {
  applyPairing,
  createProfile,
  isTrusted,
  normalizeProfile,
  sanitizeFolderName,
  textToBase64Url,
  type Organization,
  type TrustedDevice,
  type UserProfile,
  type Workspace,
} from "@/lib/cloudCore";
import { graphJson, graphRequest, GraphError, identityToken, SHARED_SCOPES, SHAREPOINT_SCOPES, LOGIN_SCOPES } from "@/lib/microsoft";

export interface DriveItem {
  id: string;
  name: string;
  eTag?: string;
  folder?: Record<string, unknown>;
  parentReference?: { driveId?: string };
  "@microsoft.graph.downloadUrl"?: string;
}

export interface DataRecord {
  key: string;
  value: string | null;
  changedAt: string;
}

export interface RemoteEntry {
  name: string;
  eTag: string;
  id?: string | undefined;
  read(): Promise<DataRecord | null>;
}

export interface RecordStore {
  list(): Promise<RemoteEntry[]>;
  /** `previous` is the version being replaced; without it the file must not exist yet. Returns the new ETag. */
  write(name: string, record: DataRecord, previous: { eTag: string; id?: string | undefined } | null): Promise<{ eTag: string; id?: string | undefined }>;
}

export const isConflict = (error: unknown) => error instanceof GraphError && (error.status === 409 || error.status === 412);
const isStatus = (error: unknown, status: number) => error instanceof GraphError && error.status === status;
const enc = encodeURIComponent;
const jsonInit = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

/**
 * Reads file content. Graph answers `/content` with a redirect that browsers refuse to follow,
 * so the short-lived download address of the file is used instead (without the access token).
 */
async function download(account: AccountInfo, item: DriveItem, scopes: string[]): Promise<unknown> {
  let url = item["@microsoft.graph.downloadUrl"];
  if (!url) {
    const base = item.parentReference?.driveId ? `/drives/${enc(item.parentReference.driveId)}` : "/me/drive";
    url = (await graphJson<DriveItem>(account, `${base}/items/${enc(item.id)}`, {}, scopes))["@microsoft.graph.downloadUrl"];
  }
  if (!url) throw new Error("OneDrive nie udostępnił adresu pobrania pliku.");
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new GraphError(response.status, "Nie udało się pobrać pliku z OneDrive.");
  return response.json();
}

/* ---- personal profile: user-profile.json in the app folder ---- */

const APPROOT = "/me/drive/special/approot";
const PROFILE = `${APPROOT}:/user-profile.json`;

interface StoredProfile {
  profile: UserProfile;
  eTag: string;
}

async function readProfile(account: AccountInfo): Promise<StoredProfile | null> {
  let item: DriveItem;
  try {
    item = await graphJson<DriveItem>(account, PROFILE);
  } catch (error) {
    if (isStatus(error, 404)) return null;
    throw error;
  }
  return { profile: normalizeProfile(await download(account, item, LOGIN_SCOPES)), eTag: item.eTag ?? "*" };
}

async function writeProfile(account: AccountInfo, profile: UserProfile, eTag: string | null): Promise<void> {
  await graphRequest(
    account,
    `${PROFILE}:/content${eTag ? "" : "?@microsoft.graph.conflictBehavior=fail"}`,
    jsonInit("PUT", profile, eTag ? { "If-Match": eTag } : {}),
  );
}

/**
 * Reads the profile, applies a change and saves it; repeats if another device saved in between.
 * `change` returns null when there is nothing to save. A missing profile is created with `firstDevice`.
 */
export async function updateProfile(
  account: AccountInfo,
  change: (profile: UserProfile) => UserProfile | null,
  firstDevice?: TrustedDevice,
): Promise<UserProfile> {
  for (let attempt = 0; ; attempt++) {
    try {
      const stored = await readProfile(account);
      if (!stored) {
        if (!firstDevice) throw new Error("Nie znaleziono profilu na OneDrive. Wyloguj się i zaloguj ponownie.");
        const created = createProfile(firstDevice);
        const profile = change(created) ?? created;
        await writeProfile(account, profile, null);
        return profile;
      }
      const next = change(stored.profile);
      if (!next) return stored.profile;
      await writeProfile(account, next, stored.eTag);
      return next;
    } catch (error) {
      if (!isConflict(error) || attempt >= 3) throw error;
    }
  }
}

/** Loads the profile; the first device of an account (or after all devices were removed) is trusted at once. */
export function openProfile(account: AccountInfo, device: TrustedDevice): Promise<UserProfile> {
  return updateProfile(account, (p) => (p.trustedDevices.length ? null : { ...p, trustedDevices: [device] }), device);
}

export async function pairNewDevice(account: AccountInfo, device: TrustedDevice, code: string): Promise<UserProfile> {
  let failure: string | null = null;
  const profile = await updateProfile(account, (current) => {
    const result = applyPairing(current, code, device);
    failure = result.error;
    return result.profile === current ? null : result.profile;
  });
  if (failure) throw new Error(failure);
  if (!isTrusted(profile, device.id)) throw new Error("Nie udało się zatwierdzić urządzenia.");
  return profile;
}

/* ---- data records ---- */

const DATA_FOLDER = "data";
const SHARED_DATA_FOLDER = ".the-bos-data";

/** Readable and unique also on drives that ignore letter case. */
export function recordFileName(key: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return `${key.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}-${hash.toString(16).padStart(8, "0")}.json`;
}

const isRecord = (v: unknown): v is DataRecord => {
  const r = v as Partial<DataRecord> | null;
  return !!r && typeof r.key === "string" && (typeof r.value === "string" || r.value === null);
};

async function ensureFolder(account: AccountInfo, parentPath: string, name: string, scopes: string[]): Promise<void> {
  try {
    await graphJson(account, `${parentPath}/children`, jsonInit("POST", { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }), scopes);
  } catch (error) {
    if (!isStatus(error, 409)) throw error;
  }
}

function graphStore(account: AccountInfo, organization: Organization | null): RecordStore {
  const scopes = organization ? SHARED_SCOPES : LOGIN_SCOPES;
  const root = organization ? `/drives/${enc(organization.driveId!)}/items/${enc(organization.folderId!)}` : APPROOT;
  const folderName = organization ? SHARED_DATA_FOLDER : DATA_FOLDER;
  const folder = `${root}:/${folderName}`;
  return {
    async list() {
      const entries: RemoteEntry[] = [];
      let next: string | undefined = `${folder}:/children?$top=200`;
      try {
        while (next) {
          const page: { value: DriveItem[]; "@odata.nextLink"?: string } = await graphJson(account, next, {}, scopes);
          for (const item of page.value) {
            if (!item.name.endsWith(".json") || !item.eTag) continue;
            entries.push({
              name: item.name,
              eTag: item.eTag,
              id: item.id,
              read: async () => {
                try {
                  const value = await download(account, item, scopes);
                  return isRecord(value) ? value : null;
                } catch (error) {
                  if (error instanceof SyntaxError) return null;
                  throw error;
                }
              },
            });
          }
          next = page["@odata.nextLink"];
        }
      } catch (error) {
        if (!isStatus(error, 404)) throw error;
        // First use: create the data folder. A 404 here means the company folder itself is out of reach.
        await ensureFolder(account, root, folderName, scopes);
        return [];
      }
      return entries;
    },
    async write(name, record, previous) {
      if (!organization) {
        // The app folder permission covers plain uploads.
        const query = previous ? "" : "?@microsoft.graph.conflictBehavior=fail";
        const item = await graphJson<DriveItem>(
          account,
          `${folder}/${enc(name)}:/content${query}`,
          jsonInit("PUT", record, previous ? { "If-Match": previous.eTag } : {}),
          scopes,
        );
        return { eTag: item.eTag!, id: item.id };
      }
      // Shared files: an upload session honours If-Match.
      const target = previous?.id
        ? `/drives/${enc(organization.driveId!)}/items/${enc(previous.id)}/createUploadSession`
        : `${folder}/${enc(name)}:/createUploadSession`;
      const session = await graphJson<{ uploadUrl: string }>(
        account,
        target,
        jsonInit("POST", { item: { "@microsoft.graph.conflictBehavior": previous ? "replace" : "fail" } }, previous ? { "If-Match": previous.eTag } : {}),
        scopes,
      );
      const bytes = new TextEncoder().encode(JSON.stringify(record));
      if (bytes.length >= 60 * 1024 * 1024) throw new Error("Dane firmy przekroczyły 60 MB. Usuń część zdjęć lub załączników.");
      // The upload address is pre-authorised: sending the token to it would be rejected.
      const response = await fetch(session.uploadUrl, {
        method: "PUT",
        headers: { "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}` },
        body: bytes,
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw new GraphError(response.status, "Nie udało się zapisać pliku firmy.");
      const item = (await response.json()) as DriveItem;
      return { eTag: item.eTag!, id: item.id };
    },
  };
}

/** Optional company server. The contract is described in docs/company-server.md. */
export function serverStore(account: AccountInfo, serverUrl: string): RecordStore {
  const call = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${await identityToken(account)}`);
    const response = await fetch(`${serverUrl}${path}`, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(120_000) });
    if (response.status === 401 || response.status === 403) throw new GraphError(403, "Serwer firmowy odmówił dostępu temu kontu.");
    if (!response.ok) throw new GraphError(response.status, `Serwer firmowy zwrócił błąd ${response.status}.`);
    return response;
  };
  return {
    async list() {
      const body = (await (await call("/records")).json()) as { records: { name: string; eTag: string; record: unknown }[] };
      return body.records.map((r) => ({ name: r.name, eTag: r.eTag, read: async () => (isRecord(r.record) ? r.record : null) }));
    },
    async write(name, record, previous) {
      const response = await call(`/records/${enc(name)}`, jsonInit("PUT", record, previous ? { "If-Match": previous.eTag } : { "If-None-Match": "*" }));
      const body = (await response.json()) as { eTag: string };
      return { eTag: body.eTag };
    },
  };
}

export function recordStore(account: AccountInfo, workspace: Workspace): RecordStore {
  const organization = workspace.organization;
  return organization?.mode === "server" ? serverStore(account, organization.serverUrl!) : graphStore(account, organization);
}

/* ---- choosing and creating company locations ---- */

export async function listOneDriveFolders(account: AccountInfo): Promise<DriveItem[]> {
  const result = await graphJson<{ value: DriveItem[] }>(account, "/me/drive/root/children?$top=200", {}, SHARED_SCOPES);
  return result.value.filter((item) => !!item.folder);
}

const shareId = (url: string) => `u!${textToBase64Url(url.trim())}`;

export async function resolveShare(account: AccountInfo, url: string): Promise<DriveItem> {
  // Redeeming the link also gives the signed-in person lasting access, where the link allows it.
  return graphJson<DriveItem>(account, `/shares/${shareId(url)}/driveItem`, { headers: { Prefer: "redeemSharingLinkIfNecessary" } }, SHARED_SCOPES);
}

export async function getOneDriveRoot(account: AccountInfo): Promise<DriveItem> {
  return graphJson<DriveItem>(account, "/me/drive/root", {}, SHARED_SCOPES);
}

export async function searchSharePointSites(account: AccountInfo, query: string): Promise<{ id: string; displayName?: string; name?: string }[]> {
  const result = await graphJson<{ value: { id: string; displayName?: string; name?: string }[] }>(
    account,
    `/sites?search=${enc(query.trim() || "*")}`,
    {},
    SHAREPOINT_SCOPES,
  );
  return result.value;
}

export async function listSiteDrives(account: AccountInfo, siteId: string): Promise<{ id: string; name: string }[]> {
  return (await graphJson<{ value: { id: string; name: string }[] }>(account, `/sites/${enc(siteId)}/drives`, {}, SHAREPOINT_SCOPES)).value;
}

export async function getDriveRoot(account: AccountInfo, driveId: string): Promise<DriveItem> {
  return graphJson<DriveItem>(account, `/drives/${enc(driveId)}/root`, {}, SHARED_SCOPES);
}

export async function createCompanyFolder(account: AccountInfo, driveId: string, parentId: string, name: string, id: string): Promise<DriveItem> {
  return graphJson<DriveItem>(
    account,
    `/drives/${enc(driveId)}/items/${enc(parentId)}/children`,
    jsonInit("POST", { name: `The BOS - ${sanitizeFolderName(name)} - ${id.slice(0, 8)}`, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
    SHARED_SCOPES,
  );
}

/** Throws a readable 403/404 message when the person has not been given access yet. */
export async function verifyCompanyAccess(account: AccountInfo, organization: Organization): Promise<void> {
  if (organization.mode === "server") {
    await serverStore(account, organization.serverUrl!).list();
    return;
  }
  await graphJson(account, `/drives/${enc(organization.driveId!)}/items/${enc(organization.folderId!)}`, {}, SHARED_SCOPES);
}
