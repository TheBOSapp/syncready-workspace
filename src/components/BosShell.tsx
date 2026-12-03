import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { isSyncedKey, markDirty, pendingCount, syncNow, type SyncStatus } from "@/lib/sync";
import { setupPwa } from "@/lib/pwa";
import { OneDriveGuide } from "@/components/OneDriveGuide";

// Shared by the Lovable route (src/routes/index.tsx) and the GitHub Pages build (pages/main.tsx).
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const STATUS_LABEL: Record<SyncStatus, string> = {
  local: "Tylko na tym urządzeniu",
  offline: "Offline — zmiany czekają",
  syncing: "Synchronizuję…",
  synced: "Zsynchronizowano",
  error: "Błąd synchronizacji",
};
const STATUS_COLOR: Record<SyncStatus, string> = {
  local: "bg-muted-foreground",
  offline: "bg-amber-500",
  syncing: "bg-sky-500",
  synced: "bg-emerald-500",
  error: "bg-destructive",
};

export function BosShell() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SyncStatus>("local");
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const [update, setUpdate] = useState<(() => void) | null>(null);
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const busy = useRef(false);
  const again = useRef(false);

  const run = useCallback(
    async (reloadOnChange: boolean) => {
      setPending(pendingCount());
      if (!user) return setStatus("local");
      if (!navigator.onLine) return setStatus("offline");
      if (busy.current) {
        again.current = true;
        return;
      }
      busy.current = true;
      setStatus("syncing");
      try {
        const changed = await syncNow(user.id);
        setStatus("synced");
        if (changed && reloadOnChange) frame.current?.contentWindow?.location.reload();
      } catch (e) {
        console.error(e);
        setStatus(navigator.onLine ? "error" : "offline");
      } finally {
        busy.current = false;
        setPending(pendingCount());
        if (again.current) {
          again.current = false;
          void run(false);
        }
      }
    },
    [user],
  );

  // Auth
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // First sync before the app opens, so it starts with the newest data.
  useEffect(() => {
    if (!authReady || ready) return;
    const t = setTimeout(() => setReady(true), 6000);
    void run(false).finally(() => {
      clearTimeout(t);
      setReady(true);
    });
    return () => clearTimeout(t);
  }, [authReady, ready, run]);

  // Sync triggers
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== localStorage || !isSyncedKey(e.key)) return;
      markDirty(e.key);
      setPending(pendingCount());
      clearTimeout(timer);
      timer = setTimeout(() => void run(false), 2000);
    };
    const onWake = () => void run(true);
    const onVisible = () => document.visibilityState === "visible" && void run(true);
    const onOffline = () => setStatus(user ? "offline" : "local");
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", onWake);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    const iv = setInterval(() => void run(false), 60000);
    void run(true);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", onWake);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(iv);
      clearTimeout(timer);
    };
  }, [ready, run, user]);

  // Install + updates
  useEffect(() => {
    void setupPwa((apply) => setUpdate(() => apply));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", () => setInstalled(true));
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  return (
    <div className="fixed inset-0 bg-background">
      {ready ? (
        <iframe ref={frame} src={`${import.meta.env.BASE_URL}bos.html`} title="The BOS" className="h-full w-full border-0" />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Wczytuję dane…</div>
      )}

      {update && (
        <div className="fixed left-1/2 top-3 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          <span>Jest nowa wersja aplikacji</span>
          <button onClick={update} className="rounded-full bg-amber-500 px-3 py-1 font-medium text-black">
            Zainstaluj aktualizację
          </button>
        </div>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Synchronizacja i konto"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-40 md:bottom-3 flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1.5 text-xs text-card-foreground shadow-md backdrop-blur"
      >
        <span className={`h-2.5 w-2.5 rounded-full ${STATUS_COLOR[status]}`} />
        {STATUS_LABEL[status]}
        {pending > 0 && user && <span className="text-muted-foreground">({pending})</span>}
      </button>

      {open && (
        <SyncPanel
          user={user}
          status={status}
          onClose={() => setOpen(false)}
          onSync={() => void run(true)}
          install={!installed && installEvt ? () => void installEvt.prompt().then(() => setInstallEvt(null)) : null}
          installed={installed}
          onUpdate={update}
        />
      )}
    </div>
  );
}

function SyncPanel(props: {
  user: User | null;
  status: SyncStatus;
  onClose: () => void;
  onSync: () => void;
  install: (() => void) | null;
  installed: boolean;
  onUpdate: (() => void) | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [guide, setGuide] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    const res =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } });
    setLoading(false);
    if (res.error) return setMsg(res.error.message);
    if (mode === "up" && !res.data.session) setMsg("Sprawdź skrzynkę e-mail i potwierdź konto, potem się zaloguj.");
  }

  const btn = "w-full rounded-md px-3 py-2 text-sm font-medium";
  return (
    <div className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] left-3 z-50 max-h-[calc(100dvh-9rem)] md:bottom-14 md:max-h-[calc(100dvh-5rem)] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Konto i synchronizacja</h2>
        <button onClick={props.onClose} aria-label="Zamknij" className="text-muted-foreground">
          ✕
        </button>
      </div>

      {props.user ? (
        <div className="space-y-2 text-sm">
          <p>
            Zalogowano jako <b>{props.user.email}</b>. Dane zapisują się na urządzeniu i w chmurze, także bez internetu —
            wyślą się po połączeniu.
          </p>
          <button onClick={props.onSync} className={`${btn} bg-primary text-primary-foreground`}>
            Synchronizuj teraz
          </button>
          <button onClick={() => void supabase.auth.signOut()} className={`${btn} border`}>
            Wyloguj
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-2 text-sm">
          <p className="text-muted-foreground">Zaloguj się, żeby dane synchronizowały się między urządzeniami.</p>
          <input type="email" required placeholder="E-mail" aria-label="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2" />
          <input type="password" required minLength={6} placeholder="Hasło" aria-label="Hasło" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2" />
          <button disabled={loading} className={`${btn} bg-primary text-primary-foreground`}>
            {mode === "in" ? "Zaloguj się" : "Załóż konto"}
          </button>
          <button type="button" onClick={() => setMode(mode === "in" ? "up" : "in")} className="w-full text-xs text-muted-foreground underline">
            {mode === "in" ? "Nie masz konta? Załóż je" : "Masz konto? Zaloguj się"}
          </button>
          {msg && <p className="text-xs">{msg}</p>}
        </form>
      )}

      <div className="mt-4 space-y-2 border-t pt-3 text-sm">
        <button onClick={() => setGuide(true)} className={`${btn} border`}>
          Jak podłączyć firmowy OneDrive
        </button>
        {guide && <OneDriveGuide onClose={() => setGuide(false)} />}
        {props.onUpdate && (
          <button onClick={props.onUpdate} className={`${btn} bg-amber-500 text-black`}>
            Zainstaluj aktualizację
          </button>
        )}
        {props.installed ? (
          <p className="text-xs text-muted-foreground">Aplikacja jest zainstalowana na tym urządzeniu.</p>
        ) : props.install ? (
          <button onClick={props.install} className={`${btn} border`}>
            Zainstaluj aplikację
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">
            Instalacja: na iPhonie/iPadzie w Safari „Udostępnij → Do ekranu początkowego”; na komputerze ikona instalacji
            w pasku adresu Chrome/Edge. Działa w opublikowanej aplikacji.
          </p>
        )}
      </div>
    </div>
  );
}
