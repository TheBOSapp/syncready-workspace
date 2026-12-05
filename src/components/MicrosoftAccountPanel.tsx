import { useEffect, useState } from "react";
import { generatePairingCode, removeDevice } from "@/lib/cloudCore";
import { deviceId, type CloudSession } from "@/lib/useCloudSession";
import { OrganizationManager } from "@/components/OrganizationManager";
import { SetupGuide } from "@/components/SetupGuide";

const primary = "w-full rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondary = "w-full rounded-md border px-3 py-2 text-sm disabled:opacity-50";

export function MicrosoftAccountPanel(props: {
  session: CloudSession;
  onClose: () => void;
  installed: boolean;
  install: (() => void) | null;
  onUpdate: (() => void) | null;
}) {
  const { session } = props;
  const { account, profile } = session;
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const pairing = profile?.devicePairingCode ?? null;
  const remaining = pairing ? Math.max(0, Date.parse(pairing.expiresAt) - now) : 0;

  useEffect(() => {
    if (!pairing) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pairing?.code, pairing?.expiresAt]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Operacja nie powiodła się.");
    } finally {
      setBusy(false);
    }
  }

  function remove(id: string, name: string) {
    const own = id === deviceId();
    const last = profile!.trustedDevices.length === 1;
    const question = own
      ? last
        ? "To jedyne powiązane urządzenie. Po wylogowaniu następne logowanie zostanie przyjęte bez kodu. Kontynuować?"
        : "Odłączyć to urządzenie? Aby wrócić, trzeba będzie podać nowy kod."
      : `Odłączyć „${name}”? To urządzenie będzie musiało podać nowy kod.`;
    if (!window.confirm(question)) return;
    void run(() => session.saveProfile((p) => removeDevice(p, id)));
  }

  return (
    <div role="dialog" aria-label="Konto i firmy" className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] left-3 z-50 max-h-[calc(100dvh-9rem)] w-[min(26rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-xl md:bottom-14 md:max-h-[calc(100dvh-5rem)]">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{account ? "Konto Microsoft" : "Konto i synchronizacja"}</h2>
          {account && <p className="break-all text-xs text-muted-foreground">{account.username || account.name}</p>}
        </div>
        <button onClick={props.onClose} aria-label="Zamknij" className="px-2 text-muted-foreground">✕</button>
      </div>

      {!account || !profile ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Dane zapisują się tylko na tym urządzeniu.</p>
          {session.configured ? (
            <button className={primary} onClick={() => void run(session.login)} disabled={busy}>Zaloguj przez Microsoft</button>
          ) : (
            <p className="rounded-md bg-muted p-2 text-xs">Logowanie Microsoft nie jest jeszcze skonfigurowane. Właściciel aplikacji musi dodać Application (client) ID.</p>
          )}
          {session.invite && <p className="rounded-md bg-muted p-2 text-xs">Masz zaproszenie do firmy. Zaloguj się, aby dołączyć.</p>}
        </div>
      ) : (
        <>
          <div className="space-y-2 text-sm">
            <p className="rounded-md bg-muted p-2 text-xs">
              Aktywna przestrzeń: <b>{session.workspace.name}</b>.{session.pending > 0 && ` Zmiany do wysłania: ${session.pending}.`}
            </p>
            {session.problem && <p role="alert" className="rounded-md border border-amber-500 p-2 text-xs">{session.problem}</p>}
            {session.status === "signin" && <button className={primary} onClick={() => void run(() => session.signInAgain())}>Zaloguj ponownie</button>}
            <button onClick={() => void run(session.refresh)} className={primary} disabled={busy}>Synchronizuj teraz</button>
          </div>

          <div className="mt-4">
            <OrganizationManager session={session} />
          </div>

          <section className="mt-4 space-y-3 border-t pt-4">
            <div>
              <h3 className="font-semibold">Kod logowania na nowe urządzenie</h3>
              <p className="mt-1 text-xs text-muted-foreground">Na nowym urządzeniu zaloguj się tym samym kontem Microsoft i wpisz ten kod. Działa raz, przez 10 minut.</p>
            </div>
            {pairing && remaining > 0 ? (
              <div className="rounded-lg border bg-background p-4 text-center">
                <div data-testid="pairing-code" className="text-3xl font-bold tracking-[0.3em]">{pairing.code}</div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Ważny jeszcze {Math.floor(remaining / 60_000)}:{String(Math.floor((remaining % 60_000) / 1000)).padStart(2, "0")}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Brak aktywnego kodu.</p>
            )}
            <button className={secondary} disabled={busy} onClick={() => void run(() => session.saveProfile((p) => ({ ...p, devicePairingCode: generatePairingCode() })))}>
              Wygeneruj nowy kod
            </button>
          </section>

          <section className="mt-4 space-y-2 border-t pt-4">
            <h3 className="font-semibold">Powiązane urządzenia</h3>
            {profile.trustedDevices.map((device) => (
              <div key={device.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                <div>
                  <b>{device.name}</b>
                  {device.id === deviceId() && <span className="text-muted-foreground"> · to urządzenie</span>}
                  <p className="text-muted-foreground">Dodano: {new Date(device.addedAt).toLocaleDateString("pl-PL")}</p>
                </div>
                <button className="text-muted-foreground underline" onClick={() => remove(device.id, device.name)} disabled={busy}>Odłącz</button>
              </div>
            ))}
          </section>

          <button onClick={() => void run(session.signOut)} className={`${secondary} mt-4`} disabled={busy}>Wyloguj</button>
        </>
      )}

      <section className="mt-4 space-y-2 border-t pt-4 text-sm">
        <button className={secondary} onClick={() => setGuide(true)}>Poradnik: logowanie, firmy i pracownicy</button>
        {guide && <SetupGuide onClose={() => setGuide(false)} />}
        {props.onUpdate && <button onClick={props.onUpdate} className={primary}>Zainstaluj aktualizację</button>}
        {props.installed ? (
          <p className="text-xs text-muted-foreground">Aplikacja jest zainstalowana na tym urządzeniu.</p>
        ) : props.install ? (
          <button onClick={props.install} className={secondary}>Zainstaluj aplikację</button>
        ) : (
          <p className="text-xs text-muted-foreground">Instalacja: iPhone/iPad — Safari „Udostępnij → Do ekranu początkowego”; komputer — ikona instalacji w Chrome/Edge.</p>
        )}
      </section>
      {error && <p role="alert" className="mt-3 rounded-md bg-muted p-2 text-xs">{error}</p>}
      {busy && <p className="mt-2 text-xs text-muted-foreground">Pracuję…</p>}
    </div>
  );
}
