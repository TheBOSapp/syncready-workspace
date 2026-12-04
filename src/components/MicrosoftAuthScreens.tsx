import { useState } from "react";

function Screen({ children }: { children: React.ReactNode }) {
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

export function MicrosoftLoginScreen(props: { onLogin: () => Promise<void>; onLocal: () => void; configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function login() {
    setBusy(true);
    setError(null);
    try {
      await props.onLogin();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Logowanie Microsoft nie powiodło się.");
      setBusy(false);
    }
  }
  return (
    <Screen>
      <div>
        <h1 className="text-2xl font-bold">The BOS</h1>
        <p className="mt-2 text-sm text-muted-foreground">Zaloguj się kontem Microsoft, aby synchronizować dane i pracować w firmach.</p>
      </div>
      {props.configured ? (
        <button className="w-full rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50" onClick={() => void login()} disabled={busy}>
          {busy ? "Otwieram logowanie Microsoft…" : "Zaloguj przez Microsoft"}
        </button>
      ) : (
        <p className="rounded-lg border bg-card p-3 text-left text-sm text-card-foreground">
          Aplikacja czeka na Application (client) ID. W GitHubie otwórz Settings → Secrets and variables → Actions → Variables i dodaj <b>MICROSOFT_CLIENT_ID</b>.
        </p>
      )}
      <button className="text-sm text-muted-foreground underline" onClick={props.onLocal}>Używaj lokalnie bez konta</button>
      <p className="text-xs text-muted-foreground">Tryb lokalny nie synchronizuje danych i nie obsługuje wspólnych firm.</p>
      {error && <p role="alert" className="rounded-md bg-muted p-3 text-sm">{error}</p>}
    </Screen>
  );
}

export function DevicePairingScreen(props: {
  accountName: string;
  onPair: (code: string) => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onPair(code);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Nie udało się zatwierdzić urządzenia.");
      setBusy(false);
    }
  }
  return (
    <Screen>
      <div>
        <h1 className="text-xl font-bold">Potwierdź nowe urządzenie</h1>
        <p className="mt-2 break-all text-sm text-muted-foreground">{props.accountName}</p>
        <p className="mt-2 text-sm">Na urządzeniu, które już ma dostęp do The BOS, otwórz Konto i wygeneruj 6-cyfrowy kod.</p>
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
        <button className="w-full rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || code.length !== 6}>
          {busy ? "Sprawdzam…" : "Zatwierdź urządzenie"}
        </button>
      </form>
      <button className="text-sm text-muted-foreground underline" onClick={() => void props.onLogout()}>Wyloguj</button>
      {error && <p role="alert" className="rounded-md bg-muted p-3 text-sm">{error}</p>}
    </Screen>
  );
}

export function LoadingScreen({ label = "Wczytuję dane z Microsoft…" }: { label?: string }) {
  return <Screen><p className="text-sm text-muted-foreground">{label}</p></Screen>;
}
