// In-app tutorial. The one-time setup of the app in Microsoft Entra ID is described in docs/microsoft-setup.md.
const STEPS: { title: string; items: string[] }[] = [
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
  return (
    <div role="dialog" aria-label="Instrukcja" className="fixed inset-0 z-[60] overflow-y-auto bg-background text-foreground">
      <div className="mx-auto max-w-xl space-y-4 px-4 py-6 text-sm">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">Firma i pracownicy</h2>
          <button onClick={onClose} className="rounded-md border px-3 py-1">Zamknij</button>
        </div>
        {STEPS.map((s) => (
          <section key={s.title} className="rounded-xl border bg-card p-4 text-card-foreground">
            <h3 className="mb-2 font-semibold">{s.title}</h3>
            <ul className="list-disc space-y-1 pl-5">
              {s.items.map((i) => <li key={i}>{i}</li>)}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
