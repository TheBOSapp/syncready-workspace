// In-app tutorial. The same setup is described in more detail in docs/microsoft-setup.md.
import { appUrl } from "@/lib/cloudCore";
import { MICROSOFT_CLIENT_ID } from "@/lib/microsoft";

const PORTAL = "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade";
const REPO = "https://github.com/TheBOSapp/thebos-app";

type Step = { title: string; items: string[]; links?: [label: string, url: string][]; copy?: string[] };

// Done once by the owner of the application. Names as shown by the Polish Azure portal.
const registration = (): Step => ({
  title: "Włączenie logowania Microsoft (jednorazowo, właściciel aplikacji)",
  items: [
    "Otwórz „Rejestracje aplikacji” w portalu Azure → „Nowa rejestracja”. Jeśli The BOS już tam jest (zakładka „Wszystkie aplikacje”), otwórz ją.",
    "Nazwa: The BOS. Typy kont: dowolna dzierżawa i osobiste konta Microsoft.",
    "Identyfikator URI przekierowania: platforma „Aplikacja jednostronicowa (SPA)”, pierwszy adres z listy poniżej → „Zarejestruj”.",
    "„Uwierzytelnianie” → w części SPA dodaj drugi adres → „Zapisz”. Nie twórz klucza tajnego.",
    "„Uprawnienia interfejsu API” → „Dodaj uprawnienie” → Microsoft Graph → „Uprawnienia delegowane”: User.Read, Files.ReadWrite.AppFolder, Files.ReadWrite.All, Sites.ReadWrite.All.",
    "Nad listą uprawnień: „Wyraź zgodę administratora dla…” → „Tak”.",
    "„Przegląd” → skopiuj „Identyfikator aplikacji (klienta)”. Nie „Identyfikator obiektu” ani „dzierżawy”.",
    "GitHub → zmienne repozytorium → „New repository variable”. Name: MICROSOFT_CLIENT_ID, Value: skopiowany identyfikator → „Add variable”. To ma być Variable, nie Secret.",
    "GitHub → publikacja → „Run workflow”. Po zielonym ptaszku zainstaluj w aplikacji aktualizację.",
  ],
  copy: [`${appUrl()}redirect.html`, appUrl()],
  links: [
    ["Rejestracje aplikacji (Azure)", PORTAL],
    ["Zmienne repozytorium (GitHub)", `${REPO}/settings/variables/actions`],
    ["Publikacja (GitHub)", `${REPO}/actions/workflows/pages.yml`],
  ],
});

const STEPS: Step[] = [
  {
    title: "Nowe urządzenie",
    items: [
      "Na urządzeniu z dostępem otwórz panel konta i naciśnij „Wygeneruj nowy kod”.",
      "Na nowym urządzeniu zaloguj się tym samym kontem Microsoft i wpisz kod w ciągu 10 minut.",
    ],
  },
  {
    title: "Właściciel: utwórz firmę",
    items: [
      "Panel konta → „Utwórz firmę”. Wybierz folder OneDrive, witrynę SharePoint albo adres własnego serwera.",
      "OneDrive: na onedrive.com otwórz folder „The BOS - nazwa firmy” → Udostępnij → wpisz e-maile pracowników → „Może edytować”.",
      "SharePoint: otwórz witrynę → Ustawienia → Uprawnienia witryny → dodaj pracowników jako członków.",
      "Wróć do aplikacji → „Kod i link zaproszenia” i wyślij pracownikom.",
    ],
  },
  {
    title: "Pracownik: dołącz",
    items: [
      "Zainstaluj aplikację i zaloguj się swoim kontem Microsoft.",
      "Panel konta → „Dołącz do firmy” → wklej kod lub link.",
      "Firmy przełączasz w polu „Aktywna przestrzeń”. Każda ma osobne dane.",
      "Błąd 403 lub 404 oznacza, że właściciel nie udostępnił Ci jeszcze folderu lub witryny.",
    ],
  },
  {
    title: "Dobrze wiedzieć",
    items: [
      "Gdy ktoś inny zmieni dane, pojawi się „Są nowe dane” → „Wczytaj”. Zapisz wcześniej otwarty formularz.",
      "Każda osoba z dostępem do folderu firmy może czytać i zmieniać wszystkie jej dane. Role w aplikacji tego nie ograniczają.",
      "Firma może wymagać, aby administrator Microsoft 365 zatwierdził aplikację.",
    ],
  },
];

export function SetupGuide({ onClose }: { onClose: () => void }) {
  // Until sign-in is switched on, that is what the reader needs first.
  const steps = MICROSOFT_CLIENT_ID ? [...STEPS, registration()] : [registration(), ...STEPS];
  return (
    <div role="dialog" aria-label="Instrukcja" className="fixed inset-0 z-[60] overflow-y-auto bg-background text-foreground">
      <div className="mx-auto max-w-xl space-y-4 px-4 py-6 text-sm">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">Poradnik</h2>
          <button onClick={onClose} className="rounded-md border px-3 py-1">Zamknij</button>
        </div>
        {steps.map((s) => (
          <section key={s.title} className="rounded-xl border bg-card p-4 text-card-foreground">
            <h3 className="mb-2 font-semibold">{s.title}</h3>
            <ol className={`${s.links ? "list-decimal" : "list-disc"} space-y-1 pl-5`}>
              {s.items.map((i) => <li key={i}>{i}</li>)}
            </ol>
            {s.copy?.map((address, n) => (
              <label key={address} className="mt-3 block text-xs text-muted-foreground">
                {n + 1}. adres przekierowania
                <input readOnly value={address} onFocus={(e) => e.target.select()} className="mt-1 w-full rounded-md border bg-background p-2 text-foreground" />
              </label>
            ))}
            {s.links?.map(([label, url]) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" className="mt-2 block underline">{label}</a>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
