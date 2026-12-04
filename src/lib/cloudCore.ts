// Pure, browser-independent rules for Microsoft profiles, organisations and invitations.
export type OrganizationMode = "sharepoint" | "onedrive" | "server";
export type OrganizationRole = "owner" | "member";

export interface Organization {
  id: string;
  name: string;
  mode: OrganizationMode;
  role: OrganizationRole;
  driveId?: string;
  folderId?: string;
  siteId?: string;
  serverUrl?: string;
}

export interface TrustedDevice {
  id: string;
  name: string;
  addedAt: string;
  lastSeenAt: string;
}

export interface DevicePairingCode {
  code: string;
  expiresAt: string;
}

export interface UserProfile {
  version: 1;
  settings: Record<string, unknown>;
  trustedDevices: TrustedDevice[];
  devicePairingCode: DevicePairingCode | null;
  organizations: Organization[];
}

export interface Workspace {
  id: string;
  name: string;
  organization: Organization | null;
}

export function personalWorkspace(accountId: string): Workspace {
  return { id: `personal:${accountId}`, name: "Konto osobiste", organization: null };
}

export function organizationWorkspace(organization: Organization): Workspace {
  return { id: `organization:${organization.id}`, name: organization.name, organization };
}

export function isSyncedKey(key: string | null): key is string {
  return !!key && !key.startsWith("__bos") && !key.startsWith("msal.") && !key.startsWith("sb-") && !key.startsWith("supabase");
}

export function createProfile(deviceId: string, deviceName: string): UserProfile {
  const now = new Date().toISOString();
  return {
    version: 1,
    settings: {},
    trustedDevices: [{ id: deviceId, name: deviceName, addedAt: now, lastSeenAt: now }],
    devicePairingCode: null,
    organizations: [],
  };
}

export function normalizeProfile(value: unknown): UserProfile {
  if (!value || typeof value !== "object") throw new Error("Plik profilu na OneDrive jest nieprawidłowy.");
  const input = value as Partial<UserProfile>;
  return {
    version: 1,
    settings: input.settings && typeof input.settings === "object" ? input.settings : {},
    trustedDevices: Array.isArray(input.trustedDevices)
      ? input.trustedDevices.filter((d): d is TrustedDevice => !!d && typeof d.id === "string" && typeof d.name === "string")
      : [],
    devicePairingCode:
      input.devicePairingCode && typeof input.devicePairingCode.code === "string" && typeof input.devicePairingCode.expiresAt === "string"
        ? input.devicePairingCode
        : null,
    organizations: Array.isArray(input.organizations)
      ? input.organizations.filter((o): o is Organization => !!o && typeof o.id === "string" && typeof o.name === "string")
      : [],
  };
}

export function codeFromFraction(fraction: number): string {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction >= 1) throw new Error("Wartość losowa musi być z zakresu [0, 1).");
  return String(Math.floor(fraction * 1_000_000)).padStart(6, "0");
}

export function generatePairingCode(now = Date.now()): DevicePairingCode {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return {
    code: codeFromFraction((values[0] ?? 0) / 4_294_967_296),
    expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
  };
}

export function pairingCodeError(profile: UserProfile, enteredCode: string, now = Date.now()): string | null {
  const expected = profile.devicePairingCode;
  if (!expected) return "Na zatwierdzonym urządzeniu wygeneruj najpierw kod logowania.";
  if (!Number.isFinite(Date.parse(expected.expiresAt)) || Date.parse(expected.expiresAt) <= now)
    return "Kod wygasł. Wygeneruj nowy kod na zatwierdzonym urządzeniu.";
  if (!/^\d{6}$/.test(enteredCode) || enteredCode !== expected.code) return "Nieprawidłowy kod. Sprawdź go i spróbuj ponownie.";
  return null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function encodeOrganizationInvite(organization: Organization): string {
  const payload = {
    version: 1,
    organization: {
      id: organization.id,
      name: organization.name,
      mode: organization.mode,
      ...(organization.driveId ? { driveId: organization.driveId } : {}),
      ...(organization.folderId ? { folderId: organization.folderId } : {}),
      ...(organization.siteId ? { siteId: organization.siteId } : {}),
      ...(organization.serverUrl ? { serverUrl: organization.serverUrl } : {}),
    },
  };
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
}

export function decodeOrganizationInvite(token: string): Organization {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(token.trim()))) as {
      version?: number;
      organization?: Partial<Organization>;
    };
    const org = parsed.organization;
    if (
      parsed.version !== 1 ||
      !org ||
      typeof org.id !== "string" ||
      typeof org.name !== "string" ||
      !["onedrive", "sharepoint", "server"].includes(org.mode ?? "") ||
      ((org.mode === "onedrive" || org.mode === "sharepoint") && (!org.driveId || !org.folderId)) ||
      (org.mode === "server" && !org.serverUrl)
    ) {
      throw new Error("invalid");
    }
    return {
      id: org.id,
      name: org.name,
      mode: org.mode as OrganizationMode,
      role: "member",
      ...(org.driveId ? { driveId: org.driveId } : {}),
      ...(org.folderId ? { folderId: org.folderId } : {}),
      ...(org.siteId ? { siteId: org.siteId } : {}),
      ...(org.serverUrl ? { serverUrl: org.serverUrl } : {}),
    };
  } catch {
    throw new Error("Kod firmy jest nieprawidłowy lub uszkodzony.");
  }
}

export function organizationInviteLink(token: string): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}#invite=${encodeURIComponent(token)}`;
}

export function storageFileName(key: string): string {
  return `${bytesToBase64Url(new TextEncoder().encode(key))}.json`;
}

export function assertCloudOrganization(organization: Organization): void {
  if (organization.mode === "server") throw new Error("Serwer firmowy nie jest używany w tej wersji bez backendu.");
  if (!organization.driveId || !organization.folderId) throw new Error("Konfiguracja folderu firmy jest niekompletna.");
}
