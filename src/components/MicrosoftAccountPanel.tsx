import { useEffect, useState } from "react";
import type { AccountInfo } from "@azure/msal-browser";
import { generatePairingCode, type UserProfile, type Workspace } from "@/lib/cloudCore";
import type { SyncStatus } from "@/lib/microsoftSync";
import { OrganizationManager } from "@/components/OrganizationManager";

const buttonClass = "w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondaryButton = "w-full rounded-md border px-3 py-2 text-sm disabled:opacity-50";

export function MicrosoftAccountPanel(props: {
  account: AccountInfo;
  profile: UserProfile;
  deviceId: string;
  workspace: Workspace;
  status: SyncStatus;
  pending: number;
  pendingInvite: string;
  installed: boolean;
  install: (() => void) | null;
  onUpdate: (() => void) | null;
  onClose: () => void;
  onSync: () => void;
  onSaveProfile: (profile: UserProfile) => Promise<void>;
  onSwitchWorkspace: (workspace: Workspace) => Promise<void>;
  onInviteHandled: () => void;
  onSignOut: () => Promise<void>;
  onDeviceRemoved: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pairing = props.profile.devicePairingCode;

  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Operacja nie powiodła się.");
    } finally {
      setBusy(false);
    }
  }

  async function generateCode() {
    await run(async () => {
      await props.onSaveProfile({ ...props.profile, devicePairingCode: generatePairingCode() });
      setNow(Date.now());
    });
  }

  async function removeDevice(id: string, name: string) {
    if (!window.confirm(`Usunąć urządzenie „${name}”? Przy następnym wejściu będzie musiało podać nowy kod.`)) return;
    await run(async () => {
      await props.onSaveProfile({
        ...props.profile,
        trustedDevices: props.profile.trustedDevices.filter((device) => device.id !== id),
        devicePairingCode: null,
      });
      if (id === props.deviceId) props.onDeviceRemoved();
    });
  }

  const remaining = pairing ? Math.max(0, Date.parse(pairing.expiresAt) - now) : 0;
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);

  return (
    <div className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] left-3 z-50 max-h-[calc(100dvh-9rem)] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-xl md:bottom-14 md:max-h-[calc(100dvh-5rem)]" role="dialog" aria-label="Konto Microsoft i firmy">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Konto Microsoft</h2>
          <p className="break-all text-xs text-muted-foreground">{props.account.name || props.account.username}</p>
        </div>
        <button onClick={props.onClose} aria-label="Zamknij" className="text-muted-foreground">✕</button>
      </div>

      <div className="space-y-2 text-sm">
        <p className="rounded-md bg-muted p-2 text-xs">
          Dane zapisują się lokalnie i na OneDrive/SharePoint. Aktywna przestrzeń: <b>{props.workspace.name}</b>.
          {props.pending > 0 && ` Zmiany oczekujące: ${props.pending}.`}
        </p>
        <button onClick={props.onSync} className={buttonClass} disabled={busy}>Synchronizuj teraz</button>
        <button onClick={() => void run(props.onSignOut)} className={secondaryButton} disabled={busy}>Wyloguj</button>
      </div>

      <section className="mt-4 space-y-3 border-t pt-4">
        <div>
          <h3 className="font-semibold">Kod logowania na nowe urządzenie</h3>
          <p className="mt-1 text-xs text-muted-foreground">Na drugim urządzeniu zaloguj się tym samym kontem Microsoft i wpisz ten kod.</p>
        </div>
        {pairing && remaining > 0 ? (
          <div className="rounded-lg border bg-background p-4 text-center">
            <div className="text-3xl font-bold tracking-[0.3em]">{pairing.code}</div>
            <p className="mt-2 text-xs text-muted-foreground">Ważny jeszcze {minutes}:{String(seconds).padStart(2, "0")}</p>
          </div>
        ) : (
          pairing && <p className="text-xs">Kod wygasł. Wygeneruj nowy.</p>
        )}
        <button onClick={() => void generateCode()} className={secondaryButton} disabled={busy}>
          {pairing ? "Wygeneruj nowy kod" : "Wygeneruj kod"}
        </button>
      </section>

      <section className="mt-4 space-y-2 border-t pt-4">
        <h3 className="font-semibold">Powiązane urządzenia</h3>
        {props.profile.trustedDevices.map((device) => (
          <div key={device.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
            <div>
              <b>{device.name}</b>
              {device.id === props.deviceId && <span className="text-muted-foreground"> · to urządzenie</span>}
              <p className="text-muted-foreground">Dodano: {new Date(device.addedAt).toLocaleDateString("pl-PL")}</p>
            </div>
            <button className="text-muted-foreground underline" onClick={() => void removeDevice(device.id, device.name)} disabled={busy}>Usuń</button>
          </div>
        ))}
      </section>

      <div className="mt-4">
        <OrganizationManager
          account={props.account}
          profile={props.profile}
          activeWorkspace={props.workspace}
          pendingInvite={props.pendingInvite}
          onSaveProfile={props.onSaveProfile}
          onSwitch={props.onSwitchWorkspace}
          onInviteHandled={props.onInviteHandled}
        />
      </div>

      <section className="mt-4 space-y-2 border-t pt-4 text-sm">
        {props.onUpdate && <button onClick={props.onUpdate} className={buttonClass}>Zainstaluj aktualizację</button>}
        {props.installed ? (
          <p className="text-xs text-muted-foreground">Aplikacja jest zainstalowana na tym urządzeniu.</p>
        ) : props.install ? (
          <button onClick={props.install} className={secondaryButton}>Zainstaluj aplikację</button>
        ) : (
          <p className="text-xs text-muted-foreground">Instalacja: iPhone/iPad — Safari „Udostępnij → Do ekranu początkowego”; komputer — ikona instalacji w Chrome/Edge.</p>
        )}
      </section>
      {(message || props.status === "error") && <p className="mt-3 rounded-md bg-muted p-2 text-xs" role="alert">{message || "Synchronizacja nie powiodła się. Sprawdź połączenie i dostęp do plików."}</p>}
      {busy && <p className="mt-2 text-xs text-muted-foreground">Pracuję…</p>}
    </div>
  );
}
