import { useEffect, useState } from "react";
import { setupPwa } from "@/lib/pwa";
import { useCloudSession, type SyncStatus } from "@/lib/useCloudSession";
import { BlockedScreen, DevicePairingScreen, LoadingScreen, MicrosoftLoginScreen } from "@/components/MicrosoftAuthScreens";
import { MicrosoftAccountPanel } from "@/components/MicrosoftAccountPanel";

// Shared by the Lovable route (src/routes/index.tsx) and the GitHub Pages build (pages/main.tsx).
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const STATUS: Record<SyncStatus, [label: string, color: string]> = {
  local: ["Tylko na tym urządzeniu", "bg-muted-foreground"],
  offline: ["Offline — zmiany czekają", "bg-amber-500"],
  syncing: ["Synchronizuję…", "bg-sky-500"],
  synced: ["Zsynchronizowano", "bg-emerald-500"],
  signin: ["Zaloguj ponownie", "bg-amber-500"],
  error: ["Błąd synchronizacji", "bg-destructive"],
};

export function BosShell() {
  const session = useCloudSession();
  const [open, setOpen] = useState(false);
  const [update, setUpdate] = useState<(() => void) | null>(null);
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    void setupPwa((apply) => setUpdate(() => apply));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // An invitation opens the account panel by itself.
  useEffect(() => {
    if (session.invite && session.view.kind === "app") setOpen(true);
  }, [session.invite, session.view.kind]);

  const { view, account } = session;
  const accountName = account?.username || account?.name || "";
  const [label, color] = STATUS[session.status];

  return (
    <div className="fixed inset-0 bg-background">
      {/* The frame leaves the page whenever stored data is swapped or updated. */}
      {session.mounted && view.kind === "app" && (
        <iframe ref={session.frame} src={`${import.meta.env.BASE_URL}bos.html`} title="The BOS" className="h-full w-full border-0" />
      )}
      {(view.kind === "loading" || (view.kind === "app" && !session.mounted)) && <LoadingScreen />}
      {view.kind === "login" && (
        <MicrosoftLoginScreen onLogin={session.login} onLocal={() => void session.useLocally()} error={view.error} invited={!!session.invite} />
      )}
      {view.kind === "pair" && <DevicePairingScreen accountName={accountName} onPair={session.pair} onLogout={session.signOut} />}
      {view.kind === "blocked" && (
        <BlockedScreen
          message={view.message}
          onRetry={() => void session.retry()}
          onSignIn={session.scopes ? () => void session.signInAgain() : null}
          onLogout={account ? () => void session.signOut().catch((e: Error) => window.alert(e.message)) : null}
        />
      )}

      {update && (
        <div className="fixed left-1/2 top-3 z-[70] flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          <span>Jest nowa wersja aplikacji</span>
          <button onClick={update} className="rounded-full bg-amber-500 px-3 py-1 font-medium text-black">
            Zainstaluj aktualizację
          </button>
        </div>
      )}

      {view.kind === "app" && session.incoming > 0 && (
        <div role="status" className="fixed left-1/2 top-16 z-40 flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-3 rounded-full border bg-card px-4 py-2 text-sm text-card-foreground shadow-lg">
          <span>Są nowe dane od innych</span>
          <button onClick={() => void session.loadIncoming()} className="rounded-full bg-primary px-3 py-1 font-medium text-primary-foreground">
            Wczytaj
          </button>
        </div>
      )}

      {view.kind === "app" && (
        <button
          onClick={() => setOpen((o) => !o)}
          aria-label="Konto, firmy i synchronizacja"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-40 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-full border bg-card/95 px-3 py-1.5 text-xs text-card-foreground shadow-md backdrop-blur md:bottom-3"
        >
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${color}`} />
          <span className="truncate">
            {account ? `${session.workspace.name} · ` : ""}
            {label}
          </span>
          {session.pending > 0 && account && <span className="text-muted-foreground">({session.pending})</span>}
        </button>
      )}

      {open && view.kind === "app" && (
        <MicrosoftAccountPanel
          session={session}
          onClose={() => setOpen(false)}
          install={!installed && installEvt ? () => void installEvt.prompt().then(() => setInstallEvt(null)) : null}
          installed={installed}
          onUpdate={update}
        />
      )}
    </div>
  );
}
