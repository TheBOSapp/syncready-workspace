// The state behind the app shell: who is signed in, whether this device is approved,
// which workspace is on screen and how it is synchronised.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AccountInfo } from "@azure/msal-browser";
import { isDataKey } from "@/lib/bosData";
import {
  captureInvite,
  clearInvite,
  isTrusted,
  LOCAL_WORKSPACE_ID,
  newDevice,
  organizationWorkspace,
  personalWorkspace,
  type TrustedDevice,
  type UserProfile,
  type Workspace,
} from "@/lib/cloudCore";
import { openProfile, pairNewDevice, recordStore, updateProfile } from "@/lib/cloudStore";
import { idbStore, OWNER_KEY, storageOwner, switchStorage, type KeyValue } from "@/lib/localVault";
import {
  authorize,
  completeMicrosoftLogin,
  GraphError,
  loginMicrosoft,
  logoutMicrosoft,
  MICROSOFT_CLIENT_ID,
  SignInRequiredError,
} from "@/lib/microsoft";
import { pendingCount, syncWorkspace } from "@/lib/microsoftSync";

export type SyncStatus = "local" | "offline" | "syncing" | "synced" | "signin" | "error";
export type View =
  | { kind: "loading" }
  | { kind: "login"; error?: string }
  | { kind: "pair" }
  | { kind: "blocked"; message: string }
  | { kind: "app" };

const DEVICE_KEY = "__bos_device";
const LOCAL_FLAG = "__bos_local";
const profileKey = (account: AccountInfo) => `__bos_profile:${account.homeAccountId}`;
const activeKey = (account: AccountInfo) => `__bos_active:${account.homeAccountId}`;
const settingsKey = (account: AccountInfo) => `__bos_settings:${account.homeAccountId}`;
const LOCAL: Workspace = { id: LOCAL_WORKSPACE_ID, name: "Tylko to urządzenie", organization: null };
const SETTINGS = ["awth", "awsb"]; // theme and side bar of bos.html

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) localStorage.setItem(DEVICE_KEY, (id = crypto.randomUUID()));
  return id;
}

function thisDevice(): TrustedDevice {
  const ua = navigator.userAgent;
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Urządzenie";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : "Safari";
  return newDevice(deviceId(), `${system} · ${browser}`);
}

function cachedProfile(account: AccountInfo): UserProfile | null {
  try {
    return JSON.parse(localStorage.getItem(profileKey(account)) ?? "null") as UserProfile | null;
  } catch {
    return null;
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : "Operacja nie powiodła się.");

/** Failures after which an already approved device may go on working from its own copy. */
function isTemporary(error: unknown): boolean {
  // Anything but a definite refusal: captive portals and token servers fail in many different ways.
  return !(error instanceof GraphError && (error.status === 403 || error.status === 404));
}

/** One window at a time: a second one could write its older in-memory data over newer data. */
function claimWindow(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request("the-bos-window", { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise<void>(() => {}) : undefined; // held until the window closes
    });
  });
}

/** Theme and similar preferences follow the person between approved devices. */
function mergeSettings(account: AccountInfo, profile: UserProfile): Record<string, string> | null {
  const read = () => Object.fromEntries(SETTINGS.flatMap((k) => (localStorage.getItem(k) === null ? [] : [[k, localStorage.getItem(k)!]])));
  const text = (o: Record<string, string>) => JSON.stringify(SETTINGS.map((k) => o[k] ?? null));
  const last = localStorage.getItem(settingsKey(account));
  const here = read();
  const useRemote = last === null ? Object.keys(profile.settings).length > 0 : text(here) === last;
  if (useRemote) {
    for (const key of SETTINGS) if (profile.settings[key] !== undefined) localStorage.setItem(key, profile.settings[key]!);
    localStorage.setItem(settingsKey(account), text(read()));
    return null;
  }
  localStorage.setItem(settingsKey(account), text(here));
  return text(here) === text(profile.settings) ? null : here;
}

export function useCloudSession() {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>(LOCAL);
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<SyncStatus>("local");
  const [problem, setProblem] = useState<string | null>(null);
  const [scopes, setScopes] = useState<string[] | null>(null);
  const [pending, setPending] = useState(0);
  const [incoming, setIncoming] = useState(0);
  const [invite, setInvite] = useState("");

  const frame = useRef<HTMLIFrameElement>(null);
  const accountRef = useRef<AccountInfo | null>(null);
  const workspaceRef = useRef<Workspace>(LOCAL);
  const viewRef = useRef<View["kind"]>("loading");
  const vaultRef = useRef<KeyValue | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  viewRef.current = view.kind;

  const vault = () => (vaultRef.current ??= idbStore());

  /** Sign-in, switching and synchronisation never run at the same time. */
  const exclusive = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task);
    queue.current = run.catch(() => {});
    return run;
  }, []);

  const closeApp = async () => {
    setMounted(false);
    // Wait until React has removed the frame: only then may its data be replaced.
    for (let i = 0; i < 100 && frame.current; i++) await new Promise((r) => setTimeout(r, 20));
    if (frame.current) throw new Error("Nie udało się zamknąć widoku aplikacji.");
  };

  const remember = (who: AccountInfo, next: UserProfile) => {
    localStorage.setItem(profileKey(who), JSON.stringify(next));
    setProfile(next);
  };

  const report = (error: unknown) => {
    console.error(error);
    if (error instanceof SignInRequiredError) {
      setScopes(error.scopes);
      setStatus("signin");
    } else setStatus(navigator.onLine ? "error" : "offline");
    setProblem(message(error));
  };

  const synchronise = async (who: AccountInfo, ws: Workspace) => {
    if (ws.id === LOCAL_WORKSPACE_ID) return; // local data never goes to any account
    if (!navigator.onLine) {
      setStatus("offline");
      setPending(await pendingCount(localStorage, vault(), ws.id));
      return;
    }
    setStatus("syncing");
    const result = await syncWorkspace({
      store: recordStore(who, ws),
      storage: localStorage,
      vault: vault(),
      workspaceId: ws.id,
      mayApply: () => !frame.current,
    });
    setIncoming(result.incoming);
    setPending(result.pending);
    setStatus("synced");
    setProblem(null);
    setScopes(null);
  };

  /** Must run inside `exclusive`. */
  const show = async (who: AccountInfo | null, ws: Workspace) => {
    await closeApp();
    const current = workspaceRef.current;
    if (who && current.id !== ws.id && current.id !== LOCAL_WORKSPACE_ID && storageOwner(localStorage) === current.id) {
      await synchronise(who, current).catch(console.warn); // unsent changes stay parked with that workspace
    }
    try {
      await switchStorage(localStorage, vault(), ws.id);
    } catch (error) {
      if (current.id !== ws.id) {
        await switchStorage(localStorage, vault(), current.id); // go back to where we were
        if (viewRef.current === "app") setMounted(true);
      }
      throw error;
    }
    workspaceRef.current = ws;
    setWorkspace(ws);
    setIncoming(0);
    setProblem(null);
    if (who) {
      localStorage.setItem(activeKey(who), ws.organization?.id ?? "");
      await synchronise(who, ws).catch(report);
    } else {
      setPending(0);
      setStatus("local");
    }
    setView({ kind: "app" });
    setMounted(true);
  };

  /** This device lost its approval: hide the account's data and ask for a code again. */
  const lock = async (who: AccountInfo) => {
    await closeApp();
    localStorage.removeItem(profileKey(who));
    await switchStorage(localStorage, vault(), LOCAL_WORKSPACE_ID);
    workspaceRef.current = LOCAL;
    setWorkspace(LOCAL);
    setProfile(null);
    setView({ kind: "pair" });
  };

  const enter = async (who: AccountInfo, next: UserProfile) => {
    remember(who, next);
    const settings = mergeSettings(who, next);
    if (settings) void updateProfile(who, (p) => ({ ...p, settings })).catch(console.warn);
    const wanted = next.organizations.find((o) => o.id === localStorage.getItem(activeKey(who)));
    await show(who, wanted ? organizationWorkspace(who.homeAccountId, wanted) : personalWorkspace(who.homeAccountId));
  };

  const openAccount = async (who: AccountInfo) => {
    accountRef.current = who;
    setAccount(who);
    setView({ kind: "loading" });
    let next: UserProfile;
    try {
      next = await openProfile(who, thisDevice());
    } catch (error) {
      const cached = cachedProfile(who);
      if (!cached || !isTrusted(cached, deviceId()) || !isTemporary(error)) {
        if (error instanceof SignInRequiredError) setScopes(error.scopes);
        setView({ kind: "blocked", message: navigator.onLine ? message(error) : "Pierwsze uruchomienie na tym urządzeniu wymaga internetu." });
        return;
      }
      next = cached;
    }
    if (!isTrusted(next, deviceId())) return lock(who);
    await enter(who, next);
  };

  const start = async () => {
    setInvite(captureInvite());
    if (!(await claimWindow())) {
      return setView({ kind: "blocked", message: "The BOS jest już otwarty w innym oknie lub karcie. Zamknij je i naciśnij „Spróbuj ponownie”." });
    }
    if (!MICROSOFT_CLIENT_ID) return show(null, LOCAL);
    let who: AccountInfo | null = null;
    try {
      who = await completeMicrosoftLogin();
    } catch (error) {
      console.error(error);
      if (localStorage.getItem(LOCAL_FLAG)) return show(null, LOCAL);
      return setView({ kind: "login", error: `Logowanie nie powiodło się: ${message(error)}` });
    }
    if (who) return openAccount(who);
    if (localStorage.getItem(LOCAL_FLAG)) return show(null, LOCAL);
    // Never leave an account's data visible when nobody is signed in.
    await switchStorage(localStorage, vault(), LOCAL_WORKSPACE_ID);
    setView({ kind: "login" });
  };

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void exclusive(start).catch((error) => setView({ kind: "blocked", message: message(error) }));
  }, []);

  /** One background round: check the approval and the company list, then synchronise. */
  const refresh = useCallback(
    () =>
      exclusive(async () => {
        const who = accountRef.current;
        if (!who || viewRef.current !== "app") return;
        try {
          if (!navigator.onLine) return await synchronise(who, workspaceRef.current);
          const next = await updateProfile(who, () => null);
          if (!isTrusted(next, deviceId())) return await lock(who);
          remember(who, next);
          const settings = mergeSettings(who, next);
          if (settings) remember(who, await updateProfile(who, (p) => ({ ...p, settings })));
          const org = workspaceRef.current.organization;
          if (org && !next.organizations.some((o) => o.id === org.id)) return await show(who, personalWorkspace(who.homeAccountId));
          await synchronise(who, workspaceRef.current);
        } catch (error) {
          report(error);
        }
      }),
    [],
  );

  useEffect(() => {
    if (view.kind !== "app") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStorage = (e: StorageEvent) => {
      // Another window switched workspace: this one must not go on writing into it.
      if (e.key === OWNER_KEY && e.newValue !== workspaceRef.current.id) return window.location.reload();
      if (!isDataKey(e.key)) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 3000);
    };
    const wake = () => void refresh();
    const visible = () => document.visibilityState === "visible" && wake();
    const offline = () => accountRef.current && setStatus("offline");
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    const interval = setInterval(wake, 60_000);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visible);
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [view.kind, refresh]);

  useEffect(() => {
    const onInvite = () => setInvite(captureInvite());
    window.addEventListener("hashchange", onInvite);
    window.addEventListener("storage", onInvite); // an invitation opened in another window
    return () => {
      window.removeEventListener("hashchange", onInvite);
      window.removeEventListener("storage", onInvite);
    };
  }, []);

  return {
    configured: !!MICROSOFT_CLIENT_ID,
    view, account, profile, workspace, mounted, status, problem, scopes, pending, incoming, invite, frame,
    refresh,
    login: async () => {
      localStorage.removeItem(LOCAL_FLAG);
      await loginMicrosoft();
    },
    useLocally: () => {
      localStorage.setItem(LOCAL_FLAG, "1");
      return exclusive(() => show(null, LOCAL));
    },
    /** Goes to Microsoft to sign in again or to grant the missing permission. */
    signInAgain: async (needed?: string[]) => {
      if (accountRef.current) await authorize(accountRef.current, needed ?? scopes ?? ["User.Read"]);
    },
    retry: () => {
      const who = accountRef.current;
      return who ? exclusive(() => openAccount(who)) : Promise.resolve(window.location.reload());
    },
    pair: async (code: string) => {
      const who = accountRef.current!;
      const next = await pairNewDevice(who, thisDevice(), code);
      await exclusive(() => enter(who, next));
    },
    saveProfile: (change: (p: UserProfile) => UserProfile) =>
      exclusive(async () => {
        const who = accountRef.current!;
        if (!navigator.onLine) throw new Error("Ta operacja wymaga internetu.");
        const next = await updateProfile(who, change);
        if (!isTrusted(next, deviceId())) return lock(who);
        remember(who, next);
      }),
    switchWorkspace: (next: Workspace) => exclusive(() => show(accountRef.current, next)),
    /** Reopens the app view so that waiting changes from the cloud can be written in. */
    loadIncoming: () => exclusive(() => show(accountRef.current, workspaceRef.current)),
    dismissInvite: () => {
      clearInvite();
      setInvite("");
    },
    signOut: () =>
      exclusive(async () => {
        const who = accountRef.current!;
        if (!navigator.onLine) throw new Error("Wylogowanie wymaga internetu.");
        await closeApp();
        const ws = workspaceRef.current;
        await synchronise(who, ws).catch(console.warn);
        const unsent = await pendingCount(localStorage, vault(), ws.id);
        if (unsent && !window.confirm(`Niewysłane zmiany: ${unsent}. Zostaną na tym urządzeniu i wyślą się po ponownym zalogowaniu. Wylogować?`)) {
          setMounted(true);
          return;
        }
        localStorage.removeItem(profileKey(who));
        await switchStorage(localStorage, vault(), LOCAL_WORKSPACE_ID);
        setView({ kind: "loading" });
        await logoutMicrosoft(who);
      }),
  };
}

export type CloudSession = ReturnType<typeof useCloudSession>;
