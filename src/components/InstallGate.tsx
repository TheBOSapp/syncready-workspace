import { useEffect, useState, type ReactNode } from "react";
import { captureInvite } from "@/lib/cloudCore";
import { setupPwa } from "@/lib/pwa";

// Used by the GitHub Pages build only: in a normal browser tab it shows the install screen,
// the app itself opens only when started from the installed icon.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const APP_MODES = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];

function isInstalledApp() {
  return (
    APP_MODES.some((m) => window.matchMedia(`(display-mode: ${m})`).matches) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

type Platform = "ios" | "android" | "desktop";

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac, but has a touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return /Android/.test(ua) ? "android" : "desktop";
}

const STEPS: Record<Platform, string[]> = {
  ios: [
    "Otwórz tę stronę w Safari.",
    "Stuknij przycisk „Udostępnij” (kwadrat ze strzałką w górę).",
    "Wybierz „Do ekranu początkowego”, potem „Dodaj”.",
    "Uruchom The BOS z ikony na ekranie.",
  ],
  android: [
    "Otwórz tę stronę w Chrome.",
    "Otwórz menu ⋮ w prawym górnym rogu.",
    "Wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.",
    "Uruchom The BOS z ikony na ekranie.",
  ],
  desktop: [
    "Otwórz tę stronę w Chrome lub Edge.",
    "Kliknij ikonę instalacji w pasku adresu albo w menu wybierz „Zainstaluj”.",
    "Na Macu w Safari: „Plik → Dodaj do Docka”.",
    "Uruchom The BOS z ikony na pulpicie, w menu Start lub w Docku.",
  ],
};

// The browser may fire this before React mounts, so it is captured as soon as the module loads.
let savedPrompt: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    savedPrompt = e as InstallEvent;
    listeners.forEach((l) => l());
  });
}

// A web page cannot place the icon itself, so each system gets its own instruction.
const ICON_HELP: Record<Platform, string[]> = {
  ios: ["W Safari stuknij „Udostępnij”.", "Wybierz „Do ekranu początkowego”.", "Stuknij „Dodaj”. Ikona BOS pojawi się na ekranie."],
  android: [
    "Po instalacji poszukaj ikony BOS na ekranie głównym lub na liście aplikacji.",
    "Jeśli jest tylko na liście, przytrzymaj ją i przeciągnij na ekran główny.",
  ],
  desktop: [
    "Windows: znajdź The BOS w menu Start, kliknij prawym przyciskiem i przypnij do paska zadań lub Startu.",
    "Mac: przytrzymaj ikonę The BOS w Docku i wybierz „Opcje → Zachowaj w Docku”.",
  ],
};

function IconHelp({ platform }: { platform: Platform }) {
  return (
    <section className="w-full rounded-xl border bg-card p-4 text-left text-sm text-card-foreground">
      <h2 className="mb-2 font-semibold">Dodaj ikonę na ekran</h2>
      <ol className="list-decimal space-y-2 pl-5">
        {ICON_HELP[platform].map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </section>
  );
}

export function InstallGate({ children }: { children: ReactNode }) {
  const [inApp] = useState(isInstalledApp);
  return inApp ? <>{children}</> : <InstallScreen />;
}

function InstallScreen() {
  const [platform] = useState(detectPlatform);
  const [prompt, setPrompt] = useState(savedPrompt);
  const [help, setHelp] = useState(false);
  const [done, setDone] = useState(false);
  const [invite] = useState(captureInvite);
  const [copied, setCopied] = useState(false);

  // The install screen follows the system theme.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const update = () => setPrompt(savedPrompt);
    const onInstalled = () => setDone(true);
    listeners.add(update);
    window.addEventListener("appinstalled", onInstalled);
    update();
    // Registers the service worker; nothing is in use here, so new versions apply at once.
    void setupPwa((apply) => apply());
    return () => {
      listeners.delete(update);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return setHelp(true);
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    savedPrompt = null; // a prompt can be used only once
    setPrompt(null);
    if (outcome === "accepted") setDone(true);
  }

  return (
    <main className="fixed inset-0 overflow-y-auto bg-background text-foreground">
      <div className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-5 px-4 py-10 text-center">
        {/* Black square in light mode, white square in dark mode. */}
        <picture>
          <source media="(prefers-color-scheme: dark)" srcSet={`${import.meta.env.BASE_URL}icons/logo-dark.png`} />
          <img src={`${import.meta.env.BASE_URL}icons/logo-light.png`} alt="Logo BOS" width={96} height={96} />
        </picture>
        <h1 className="text-2xl font-bold">The BOS</h1>
        {invite && (
          // On iPhone the installed app does not share storage with the browser, so the code can be carried over.
          <div className="w-full space-y-2 rounded-xl border bg-card p-4 text-sm text-card-foreground">
            <p>Masz zaproszenie do firmy. Skopiuj kod, a po instalacji i zalogowaniu wklej go w „Dołącz do firmy”.</p>
            <button
              className="w-full rounded-lg border px-3 py-2"
              onClick={() => void navigator.clipboard.writeText(invite).then(() => setCopied(true))}
            >
              {copied ? "Skopiowano" : "Kopiuj kod zaproszenia"}
            </button>
          </div>
        )}
        {done ? (
          <>
            <p role="status">Zainstalowano. Dodaj ikonę na ekran, zamknij tę kartę i uruchom The BOS z ikony.</p>
            <IconHelp platform={platform} />
          </>
        ) : (
          <>
            <p className="text-muted-foreground">Aby korzystać z aplikacji, najpierw zainstaluj ją na tym urządzeniu.</p>
            <button onClick={() => void install()} className="w-full rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground">
              Zainstaluj i dodaj ikonę
            </button>
            <IconHelp platform={platform} />
            {help && !prompt && platform !== "ios" && (
              <ol className="w-full list-decimal space-y-2 rounded-xl border bg-card py-4 pl-9 pr-4 text-left text-sm text-card-foreground">
                {STEPS[platform].map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
            <p className="text-xs text-muted-foreground">Już zainstalowana? Uruchom ją z ikony The BOS.</p>
          </>
        )}
      </div>
    </main>
  );
}
