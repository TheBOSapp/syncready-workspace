import { useState, type FormEvent, type ReactNode } from "react";

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="fixed inset-0 overflow-y-auto bg-background text-foreground">
      <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-5 px-5 py-10 text-center">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcSet={`${import.meta.env.BASE_URL}icons/logo-dark.png`} />
          <img src={`${import.meta.env.BASE_URL}icons/logo-light.png`} alt="Logo BOS" width={88} height={88} />
        </picture>
        {children}
      </div>
    </main>
  );
}

const primary = "w-full rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50";
const link = "text-sm text-muted-foreground underline";
const alert = "rounded-md bg-muted p-3 text-sm";

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  return { busy, error, run };
}

export function MicrosoftLoginScreen(props: { onLogin: () => Promise<void>; onLocal: () => void; error?: string | undefined; invited: boolean }) {
  const { busy, error, run } = useAction();
  return (
    <Screen>
      <div>
        <h1 className="text-2xl font-bold">The BOS</h1>
        <p className="mt-2 text-sm text-muted-foreground">Zaloguj się kontem Microsoft, aby synchronizować dane i pracować w firmach.</p>
      </div>
      {props.invited && <p className={alert}>Masz zaproszenie do firmy. Zaloguj się, aby dołączyć.</p>}
      <button className={primary} onClick={() => void run(props.onLogin)} disabled={busy}>
        {busy ? "Otwieram logowanie Microsoft…" : "Zaloguj przez Microsoft"}
      </button>
      <button className={link} onClick={props.onLocal}>Używaj lokalnie bez konta</button>
      <p className="text-xs text-muted-foreground">Tryb lokalny nie synchronizuje danych i nie obsługuje wspólnych firm.</p>
      {(error || props.error) && <p role="alert" className={alert}>{error || props.error}</p>}
    </Screen>
  );
}

export function DevicePairingScreen(props: { accountName: string; onPair: (code: string) => Promise<void>; onLogout: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const { busy, error, run } = useAction();
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(() => props.onPair(code));
  }
  return (
    <Screen>
      <div>
        <h1 className="text-xl font-bold">Potwierdź nowe urządzenie</h1>
        <p className="mt-2 break-all text-sm text-muted-foreground">{props.accountName}</p>
        <p className="mt-2 text-sm">
          Na urządzeniu, które już ma dostęp, otwórz panel konta (przycisk na dole ekranu) i w części „Kod logowania na nowe urządzenie” wygeneruj kod.
        </p>
      </div>
      <form onSubmit={submit} className="w-full space-y-3">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          className="w-full rounded-lg border bg-background px-4 py-3 text-center text-2xl tracking-[0.35em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          aria-label="Kod nowego urządzenia"
          required
        />
        <button className={primary} disabled={busy || code.length !== 6}>
          {busy ? "Sprawdzam…" : "Zatwierdź urządzenie"}
        </button>
      </form>
      <button className={link} onClick={() => void run(props.onLogout)}>Wyloguj</button>
      <p className="text-xs text-muted-foreground">
        Nie masz już żadnego zatwierdzonego urządzenia? Usuń plik user-profile.json z folderu aplikacji w swoim OneDrive (Aplikacje → The BOS) i zaloguj się ponownie.
      </p>
      {error && <p role="alert" className={alert}>{error}</p>}
    </Screen>
  );
}

export function BlockedScreen(props: { message: string; onRetry: () => void; onSignIn: (() => void) | null; onLogout: (() => void) | null }) {
  return (
    <Screen>
      <h1 className="text-xl font-bold">Nie udało się otworzyć konta</h1>
      <p role="alert" className={alert}>{props.message}</p>
      {props.onSignIn && <button className={primary} onClick={props.onSignIn}>Zaloguj ponownie</button>}
      <button className={primary} onClick={props.onRetry}>Spróbuj ponownie</button>
      {props.onLogout && <button className={link} onClick={props.onLogout}>Wyloguj</button>}
    </Screen>
  );
}

export function LoadingScreen() {
  return (
    <Screen>
      <p role="status" className="text-sm text-muted-foreground">Wczytuję dane…</p>
    </Screen>
  );
}
