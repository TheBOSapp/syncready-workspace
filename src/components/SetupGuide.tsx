// In-app tutorial for company owners and employees. Setting up the app itself: docs/microsoft-setup.md.
const STEPS: { title: string; items: string[] }[] = [
  {
    title: "Tworzysz firmę",
    items: [
      "Zaloguj się kontem Microsoft.",
      "Panel konta → „Utwórz firmę”. Wpisz nazwę i wybierz folder OneDrive, witrynę SharePoint albo adres własnego serwera.",
      "OneDrive: na onedrive.com otwórz folder „The BOS - nazwa firmy” → Udostępnij → wpisz e-maile pracowników → „Może edytować”.",
      "SharePoint: otwórz witrynę → Ustawienia → Uprawnienia witryny → dodaj pracowników jako członków.",
      "Wróć do aplikacji → „Kod i link zaproszenia” i wyślij pracownikom.",
      "Udostępniaj tylko zaufanym osobom: kto ma dostęp do folderu firmy, może czytać i zmieniać wszystkie jej dane.",
    ],
  },
  {
    title: "Dołączasz jako pracownik",
    items: [
      "Otwórz link od firmy, zainstaluj aplikację i zaloguj się swoim kontem Microsoft.",
      "Panel konta → „Dołącz do firmy” → wklej kod lub link → „Dołącz”.",
      "Jeśli pojawi się „Nadaj dostęp”, naciśnij, wyraź zgodę i powtórz.",
      "Firmy przełączasz w polu „Aktywna przestrzeń”.",
      "Błąd 403 lub 404 oznacza, że właściciel firmy nie udostępnił Ci jeszcze folderu lub witryny.",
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
            <ol className="list-decimal space-y-1 pl-5">
              {s.items.map((i) => <li key={i}>{i}</li>)}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
