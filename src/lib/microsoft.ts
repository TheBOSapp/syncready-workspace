// Microsoft identity and Graph access. This module is browser-only at runtime:
// MSAL is imported dynamically after hydration, so SSR never evaluates it.
import type { AccountInfo, PublicClientApplication } from "@azure/msal-browser";

export const MICROSOFT_CLIENT_ID = (import.meta.env.VITE_MICROSOFT_CLIENT_ID || "").trim();
export const MICROSOFT_AUTHORITY = "https://login.microsoftonline.com/common";
export const LOGIN_SCOPES = ["User.Read", "Files.ReadWrite.AppFolder", "Files.ReadWrite.All"];
export const SHAREPOINT_SCOPES = [...LOGIN_SCOPES, "Sites.ReadWrite.All"];

let clientPromise: Promise<PublicClientApplication> | null = null;

export function microsoftRedirectUri(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}

async function microsoftClient(): Promise<PublicClientApplication> {
  if (!MICROSOFT_CLIENT_ID) throw new Error("Brakuje Application (client) ID. Dodaj zmienną MICROSOFT_CLIENT_ID w GitHubu.");
  if (!clientPromise) {
    clientPromise = (async () => {
      const { PublicClientApplication } = await import("@azure/msal-browser");
      const client = new PublicClientApplication({
        auth: {
          clientId: MICROSOFT_CLIENT_ID,
          authority: MICROSOFT_AUTHORITY,
          redirectUri: microsoftRedirectUri(),
          postLogoutRedirectUri: microsoftRedirectUri(),
          navigateToLoginRequestUrl: false,
        },
        cache: { cacheLocation: "localStorage", storeAuthStateInCookie: false },
      });
      await client.initialize();
      return client;
    })();
  }
  return clientPromise;
}

export async function completeMicrosoftLogin(): Promise<AccountInfo | null> {
  if (!MICROSOFT_CLIENT_ID) return null;
  const client = await microsoftClient();
  const result = await client.handleRedirectPromise();
  const account = result?.account ?? client.getAllAccounts()[0] ?? null;
  if (account) client.setActiveAccount(account);
  return account;
}

export async function loginMicrosoft(): Promise<void> {
  const client = await microsoftClient();
  await client.loginRedirect({ scopes: LOGIN_SCOPES, redirectUri: microsoftRedirectUri() });
}

export async function logoutMicrosoft(account: AccountInfo): Promise<void> {
  const client = await microsoftClient();
  await client.logoutRedirect({ account, postLogoutRedirectUri: microsoftRedirectUri() });
}

async function accessToken(account: AccountInfo, scopes: string[]): Promise<string> {
  const client = await microsoftClient();
  try {
    const result = await client.acquireTokenSilent({ account, scopes });
    return result.accessToken;
  } catch (error) {
    const { InteractionRequiredAuthError } = await import("@azure/msal-browser");
    if (!(error instanceof InteractionRequiredAuthError)) throw error;
    const result = await client.acquireTokenPopup({ account, scopes });
    return result.accessToken;
  }
}

export class MicrosoftGraphError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MicrosoftGraphError";
  }
}

function graphUrl(path: string): string {
  if (/^https?:\/\//.test(path)) {
    const url = new URL(path);
    if (url.protocol !== "https:" || url.hostname !== "graph.microsoft.com") throw new Error("Niedozwolony adres Microsoft Graph.");
    return url.toString();
  }
  return `https://graph.microsoft.com/v1.0${path.startsWith("/") ? path : `/${path}`}`;
}

export async function graphRequest(
  account: AccountInfo,
  path: string,
  init: RequestInit = {},
  scopes: string[] = LOGIN_SCOPES,
): Promise<Response> {
  const token = await accessToken(account, scopes);
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(graphUrl(path), { ...init, headers });
  if (!response.ok) {
    const body = await response.text();
    let message = `Microsoft Graph zwrócił błąd ${response.status}.`;
    if (response.status === 403) message = "Brak dostępu do tego folderu lub witryny. Poproś właściciela o nadanie uprawnień w Microsoft 365.";
    if (response.status === 404) message = "Folder lub plik nie istnieje albo nie został jeszcze Ci udostępniony.";
    if (response.status === 412) message = "Te dane zmienił właśnie ktoś inny. Synchronizuj ponownie, aby bezpiecznie połączyć zmiany.";
    throw new MicrosoftGraphError(response.status, `${message}${body ? ` Szczegóły: ${body.slice(0, 500)}` : ""}`);
  }
  return response;
}

export async function graphJson<T>(account: AccountInfo, path: string, init: RequestInit = {}, scopes?: string[]): Promise<T> {
  const response = await graphRequest(account, path, init, scopes);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
