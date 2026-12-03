// In-app tutorial for the organisation owner. Instructions only: the connection itself is not built yet.
const STEPS: { title: string; items: string[] }[] = [
  {
    title: "1. Przygotuj konto",
    items: [
      "Potrzebny jest Microsoft 365 dla firm z OneDrive.",
      "Potrzebna jest osoba z uprawnieniami administratora. Jeśli to nie Ty, przekaż jej te kroki.",
      "Najlepiej użyj osobnego konta firmowego na dane, a nie prywatnego konta pracownika.",
    ],
  },
  {
    title: "2. Zarejestruj aplikację w Microsoft",
    items: [
      "Wejdź na entra.microsoft.com i zaloguj się jako administrator.",
      "Otwórz Identity → Applications → App registrations → New registration.",
      "Nazwa: The BOS. Typ kont: Accounts in this organizational directory only.",
      "Kliknij Register i zapisz Application (client) ID oraz Directory (tenant) ID.",
    ],
  },
  {
    title: "3. Dodaj adres powrotny i uprawnienia",
    items: [
      "Authentication → Add a platform → Web. Wklej adres powrotny serwera The BOS (pojawi się po uruchomieniu połączenia).",
      "API permissions → Add a permission → Microsoft Graph → Delegated: Files.ReadWrite, offline_access, User.Read.",
      "Jeśli przycisk Grant admin consent jest dostępny, kliknij go.",
    ],
  },
  {
    title: "4. Utwórz klucz tajny",
    items: [
      "Certificates & secrets → New client secret. Skopiuj od razu pole Value.",
      "Klucza nie wysyłaj e-mailem ani na czacie i nie wpisuj w plikach aplikacji. Trafi tylko do bezpiecznych ustawień serwera.",
      "Zapisz datę wygaśnięcia: przed nią trzeba utworzyć nowy klucz.",
    ],
  },
  {
    title: "5. Połącz i zaproś pracowników",
    items: [
      "Właściciel organizacji łączy firmowy OneDrive.",
      "HR tworzy dla pracownika jednorazowy kod.",
      "Pracownik otwiera https://thebosapp.github.io/thebos-app/, instaluje aplikację i wpisuje kod.",
    ],
  },
];

export function OneDriveGuide({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Jak podłączyć OneDrive" className="fixed inset-0 z-[60] overflow-y-auto bg-background text-foreground">
      <div className="mx-auto max-w-xl space-y-4 px-4 py-6 text-sm">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">Jak podłączyć firmowy OneDrive</h2>
          <button onClick={onClose} className="rounded-md border px-3 py-1">Zamknij</button>
        </div>
        <p role="note" className="rounded-lg border border-amber-500 p-3">
          Połączenie z OneDrive i kody dla pracowników są w przygotowaniu. Na razie dane NIE zapisują się na OneDrive.
          Możesz już wykonać kroki 1 i 2.
        </p>
        {STEPS.map((s) => (
          <section key={s.title} className="rounded-xl border bg-card p-4 text-card-foreground">
            <h3 className="mb-2 font-semibold">{s.title}</h3>
            <ul className="list-disc space-y-1 pl-5">
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
