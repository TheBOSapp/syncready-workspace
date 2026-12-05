// Microsoft identity (MSAL.js v5) and Microsoft Graph access.
// MSAL is imported dynamically, so server rendering never evaluates it.
import type { AccountInfo, PublicClientApplication } from "@azure/msal-browser";
import { appUrl } from "@/lib/cloudCore";

// The value comes from the GitHub repository variable MICROSOFT_CLIENT_ID (see docs/microsoft-setup.md).
export const MICROSOFT_CLIENT_ID = (import.meta.env["VITE_MICROSOFT_CLIENT_ID"] || "").trim();
export const MICROSOFT_AUTHORITY = "https://login.microsoftonline.com/common";

// Permissions are asked for only when a feature needs them: signing in for personal use
// then works also in companies that require an administrator to approve access to all files.
export const LOGIN_SCOPES = ["User.Read", "Files.ReadWrite.AppFolder"];
export const SHARED_SCOPES = [...LOGIN_SCOPES, "Files.ReadWrite.All"];
export const SHAREPOINT_SCOPES = [...SHARED_SCOPES, "Sites.ReadWrite.All"];

/** MSAL v5 needs a separate page that receives the answer from Microsoft (pages/redirect.html). */
export function microsoftRedirectUri(): string {
  return `${appUrl()}redirect.html`;
}

export class SignInRequiredError extends Error {
  constructor(public readonly scopes: string[]) {
    super("Microsoft prosi o ponowne zalogowanie lub zgodę na dostęp. Naciśnij „Zaloguj ponownie”.");
    this.name = "SignInRequiredError";
  }
}

export class GraphError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

let clientPromise: Promise<PublicClientApplication> | null = null;

function microsoftClient(): Promise<PublicClientApplication> {
  if (!MICROSOFT_CLIENT_ID) return Promise.reject(new Error("Brakuje Application (client) ID."));
  clientPromise ??= (async () => {
    const { PublicClientApplication } = await import("@azure/msal-browser");
    const client = new PublicClientApplication({
      auth: {
        clientId: MICROSOFT_CLIENT_ID,
        authority: MICROSOFT_AUTHORITY,
        redirectUri: microsoftRedirectUri(),
        postLogoutRedirectUri: appUrl(),
      },
      cache: { cacheLocation: "localStorage" },
    });
    await client.initialize();
    return client;
  })().catch((error: unknown) => {
    clientPromise = null;
    throw error;
  });
  return clientPromise;
}

/** Call once at start: finishes a sign-in redirect and returns the signed-in account. */
export async function completeMicrosoftLogin(): Promise<AccountInfo | null> {
  const client = await microsoftClient();
  const result = await client.handleRedirectPromise();
  const account = result?.account ?? client.getActiveAccount() ?? client.getAllAccounts()[0] ?? null;
  if (account) client.setActiveAccount(account);
  return account;
}

export async function loginMicrosoft(): Promise<void> {
  const client = await microsoftClient();
  await client.loginRedirect({ scopes: LOGIN_SCOPES, prompt: "select_account" });
}

export async function logoutMicrosoft(account: AccountInfo): Promise<void> {
  const client = await microsoftClient();
  await client.logoutRedirect({ account, postLogoutRedirectUri: appUrl() });
}

/** Leaves the page for Microsoft to sign in again or to grant more access. Only after a user's action. */
export async function authorize(account: AccountInfo, scopes: string[]): Promise<void> {
  const client = await microsoftClient();
  await client.acquireTokenRedirect({ account, scopes });
}

async function silentToken(account: AccountInfo, scopes: string[], forceRefresh = false) {
  const client = await microsoftClient();
  try {
    return await client.acquireTokenSilent({ account, scopes, forceRefresh });
  } catch (error) {
    const { InteractionRequiredAuthError, BrowserAuthError } = await import("@azure/msal-browser");
    // A blocked or timed-out hidden frame also means that only a visible sign-in can help.
    if (error instanceof InteractionRequiredAuthError || (error instanceof BrowserAuthError && /timed_out|monitor/.test(error.errorCode))) {
      throw new SignInRequiredError(scopes);
    }
    throw error;
  }
}

/** Proof of identity for a company's own server. The Graph access token is never sent there. */
export async function identityToken(account: AccountInfo): Promise<string> {
  let result = await silentToken(account, ["User.Read"]);
  const expires = (result.idTokenClaims as { exp?: number }).exp ?? 0;
  if (expires * 1000 < Date.now() + 60_000) result = await silentToken(account, ["User.Read"], true);
  return result.idToken;
}

export function graphErrorMessage(status: number): string {
  if (status === 401) return "Sesja Microsoft wygasła. Zaloguj się ponownie.";
  if (status === 403) return "Brak dostępu (403). Właściciel musi udostępnić Ci folder lub dodać Cię do witryny w Microsoft 365 z prawem edycji.";
  if (status === 404) return "Nie znaleziono folderu (404). Sprawdź, czy właściciel udostępnił go Twojemu kontu w Microsoft 365 i czy nie został usunięty.";
  if (status === 409 || status === 412) return "Te dane zmienił w tej chwili ktoś inny.";
  if (status === 429) return "Microsoft chwilowo ogranicza liczbę zapytań. Spróbuj za moment.";
  if (status === 507) return "Brak miejsca na dysku OneDrive/SharePoint.";
  return `Błąd Microsoft Graph (${status}).`;
}

export function graphUrl(path: string): string {
  if (!/^https?:\/\//.test(path)) return `https://graph.microsoft.com/v1.0${path}`;
  const url = new URL(path);
  if (url.protocol !== "https:" || url.hostname !== "graph.microsoft.com") throw new Error("Niedozwolony adres Microsoft Graph.");
  return url.toString();
}

export async function graphRequest(account: AccountInfo, path: string, init: RequestInit = {}, scopes = LOGIN_SCOPES): Promise<Response> {
  const url = graphUrl(path);
  const token = (await silentToken(account, scopes)).accessToken;
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000), ...init, headers });
  if (!response.ok) throw new GraphError(response.status, graphErrorMessage(response.status));
  return response;
}

export async function graphJson<T>(account: AccountInfo, path: string, init: RequestInit = {}, scopes?: string[]): Promise<T> {
  const response = await graphRequest(account, path, init, scopes);
  return (response.status === 204 ? undefined : await response.json()) as T;
}
