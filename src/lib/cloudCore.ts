// Pure rules for Microsoft profiles, device pairing, organisations and invitations.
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
  attempts?: number;
}

export interface UserProfile {
  version: 1;
  settings: Record<string, string>;
  trustedDevices: TrustedDevice[];
  devicePairingCode: DevicePairingCode | null;
  organizations: Organization[];
}

export interface Workspace {
  /** Also names the on-device copy of the data, so it includes the account. */
  id: string;
  name: string;
  organization: Organization | null;
}

export const LOCAL_WORKSPACE_ID = "local";
export const PAIRING_MINUTES = 10;
export const MAX_PAIRING_ATTEMPTS = 5;

export function personalWorkspace(accountId: string): Workspace {
  return { id: `personal:${accountId}`, name: "Konto osobiste", organization: null };
}

export function organizationWorkspace(accountId: string, organization: Organization): Workspace {
  // The location is part of the name: a device copy of one folder must never be uploaded into another.
  const location = organization.serverUrl ?? `${organization.driveId}/${organization.folderId}`;
  return { id: `org:${accountId}:${organization.id}:${location}`, name: organization.name, organization };
}

/* ---- profile and trusted devices ---- */

export function newDevice(id: string, name: string, now = Date.now()): TrustedDevice {
  const at = new Date(now).toISOString();
  return { id, name, addedAt: at, lastSeenAt: at };
}

export function createProfile(device: TrustedDevice): UserProfile {
  return { version: 1, settings: {}, trustedDevices: [device], devicePairingCode: null, organizations: [] };
}

const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function isOrganization(o: unknown): o is Organization {
  const x = o as Partial<Organization> | null;
  if (!x || !isText(x.id) || !isText(x.name)) return false;
  if (x.mode === "server") return isText(x.serverUrl);
  return (x.mode === "onedrive" || x.mode === "sharepoint") && isText(x.driveId) && isText(x.folderId);
}

export function normalizeProfile(value: unknown): UserProfile {
  if (!value || typeof value !== "object") throw new Error("Plik user-profile.json na OneDrive jest uszkodzony.");
  const input = value as Partial<UserProfile>;
  const code = input.devicePairingCode;
  return {
    version: 1,
    settings: input.settings && typeof input.settings === "object" ? input.settings : {},
    trustedDevices: Array.isArray(input.trustedDevices)
      ? input.trustedDevices.filter((d): d is TrustedDevice => !!d && isText(d.id) && typeof d.name === "string")
      : [],
    devicePairingCode: code && isText(code.code) && isText(code.expiresAt) ? code : null,
    organizations: Array.isArray(input.organizations) ? input.organizations.filter(isOrganization) : [],
  };
}

export function isTrusted(profile: UserProfile, deviceId: string): boolean {
  return profile.trustedDevices.some((d) => d.id === deviceId);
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
    expiresAt: new Date(now + PAIRING_MINUTES * 60_000).toISOString(),
    attempts: 0,
  };
}

/** Checks a code typed on a new device. The returned profile must be saved also after a failure (attempt counter). */
export function applyPairing(
  profile: UserProfile,
  entered: string,
  device: TrustedDevice,
  now = Date.now(),
): { profile: UserProfile; error: string | null } {
  if (isTrusted(profile, device.id)) return { profile, error: null };
  const expected = profile.devicePairingCode;
  if (!expected) return { profile, error: "Brak aktywnego kodu. Wygeneruj kod na zatwierdzonym urządzeniu." };
  if (!(Date.parse(expected.expiresAt) > now)) {
    return { profile: { ...profile, devicePairingCode: null }, error: "Kod wygasł. Wygeneruj nowy kod na zatwierdzonym urządzeniu." };
  }
  if (entered !== expected.code) {
    const attempts = (expected.attempts ?? 0) + 1;
    const burned = attempts >= MAX_PAIRING_ATTEMPTS;
    return {
      profile: { ...profile, devicePairingCode: burned ? null : { ...expected, attempts } },
      error: burned
        ? "Za dużo błędnych prób. Kod został unieważniony — wygeneruj nowy."
        : `Nieprawidłowy kod. Pozostało prób: ${MAX_PAIRING_ATTEMPTS - attempts}.`,
    };
  }
  return { profile: { ...profile, devicePairingCode: null, trustedDevices: [...profile.trustedDevices, device] }, error: null };
}

export function removeDevice(profile: UserProfile, deviceId: string): UserProfile {
  return { ...profile, devicePairingCode: null, trustedDevices: profile.trustedDevices.filter((d) => d.id !== deviceId) };
}

/* ---- organisations and invitations ---- */

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

export function textToBase64Url(text: string): string {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

function base64UrlToText(value: string): string {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
}

export function normalizeServerUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Podaj pełny adres serwera, np. https://bos.twojafirma.pl/api");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Adres serwera musi zaczynać się od https:// i nie może zawierać hasła.");
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

export function encodeOrganizationInvite(organization: Organization): string {
  const { role: _role, ...shared } = organization;
  return textToBase64Url(JSON.stringify({ version: 1, organization: shared }));
}

/** Accepts the bare code or the whole invitation link. The joining person is always a member. */
export function decodeOrganizationInvite(input: string): Organization {
  try {
    let token = input.trim();
    const marker = token.indexOf("#invite=");
    if (marker >= 0) token = decodeURIComponent(token.slice(marker + "#invite=".length));
    token = token.replace(/\s+/g, "");
    const parsed = JSON.parse(base64UrlToText(token)) as { version?: number; organization?: Record<string, unknown> };
    const raw = parsed.organization;
    if (parsed.version !== 1 || !raw) throw new Error("invalid");
    const organization = { ...raw, role: "member" } as unknown as Organization;
    if (!isOrganization(organization)) throw new Error("invalid");
    const out: Organization = { id: organization.id, name: organization.name.slice(0, 120), mode: organization.mode, role: "member" };
    if (organization.mode === "server") out.serverUrl = normalizeServerUrl(organization.serverUrl!);
    else {
      out.driveId = organization.driveId!;
      out.folderId = organization.folderId!;
      if (isText(organization.siteId)) out.siteId = organization.siteId;
    }
    return out;
  } catch {
    throw new Error("Kod firmy jest nieprawidłowy lub uszkodzony.");
  }
}

export function appUrl(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}

export function organizationInviteLink(token: string): string {
  return `${appUrl()}#invite=${encodeURIComponent(token)}`;
}

const INVITE_KEY = "__bos_invite";

/** Remembers an invitation from the address bar, so it survives the Microsoft sign-in redirect and installation. */
export function captureInvite(): string {
  try {
    const match = /^#invite=(.+)$/.exec(window.location.hash);
    if (match?.[1]) {
      localStorage.setItem(INVITE_KEY, decodeURIComponent(match[1]));
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    return localStorage.getItem(INVITE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function clearInvite(): void {
  localStorage.removeItem(INVITE_KEY);
}

export function sanitizeFolderName(name: string): string {
  return name.replace(/["*:<>?/\\|#%]/g, " ").replace(/\s+/g, " ").trim().replace(/\.+$/, "").slice(0, 80) || "Firma";
}
