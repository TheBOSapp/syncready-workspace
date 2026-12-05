# Konfiguracja Microsoft i obsługa firm

Aplikacja: https://thebosapp.github.io/thebos-app/

## A. Rejestracja aplikacji (jednorazowo)

Potrzebny jest katalog Microsoft Entra (ma go każda firma z Microsoft 365; prywatnie można go dostać zakładając darmowe konto Azure).

1. Wejdź na https://portal.azure.com i zaloguj się.
2. W wyszukiwarce na górze wpisz **App registrations** (Rejestracje aplikacji) i otwórz.
3. Kliknij **+ New registration**.
   - **Name:** `The BOS`
   - **Supported account types:** wybierz opcję **dowolna organizacja + konta osobiste Microsoft** („Accounts in any organizational directory and personal Microsoft accounts” / „Any Entra ID Tenant + Personal Microsoft accounts”).
   - **Redirect URI:** z listy platform wybierz **Single-page application (SPA)** i wpisz dokładnie:
     `https://thebosapp.github.io/thebos-app/redirect.html`
4. Kliknij **Register**.
5. Po lewej **Authentication** → w sekcji **Single-page application** kliknij **Add URI** i dodaj drugi adres (powrót po wylogowaniu):
   `https://thebosapp.github.io/thebos-app/`
   Kliknij **Save**. Nie zaznaczaj „Access tokens” ani „ID tokens” (implicit grant) i nie twórz client secret.
6. Po lewej **API permissions** → **+ Add a permission** → **Microsoft Graph** → **Delegated permissions**. Zaznacz:
   - `User.Read`
   - `Files.ReadWrite.AppFolder`
   - `Files.ReadWrite.All`
   - `Sites.ReadWrite.All`

   Kliknij **Add permissions**.
7. Jeśli jesteś administratorem Microsoft 365 firmy: kliknij **Grant admin consent for …** → **Yes**.
8. Po lewej **Overview** → skopiuj **Application (client) ID**.

### Wklejenie CLIENT_ID

1. https://github.com/TheBOSapp/thebos-app → **Settings** → **Secrets and variables** → **Actions**.
2. Zakładka **Variables** → **New repository variable**.
3. **Name:** `MICROSOFT_CLIENT_ID`, **Value:** skopiowany identyfikator → **Add variable**.
4. Zakładka **Actions** repozytorium → **GitHub Pages** → **Run workflow** → **Run workflow**.
5. Po kilku minutach otwórz aplikację i naciśnij „Zainstaluj aktualizację”, jeśli się pojawi.

### Zgody w firmach

- Samo logowanie prosi tylko o `User.Read` i `Files.ReadWrite.AppFolder`. O dostęp do plików wspólnych i SharePoint aplikacja prosi dopiero przy tworzeniu lub dołączaniu do firmy („Nadaj dostęp”).
- Przy domyślnych ustawieniach Microsoft 365 uprawnienia `Files.ReadWrite.All` i `Sites.ReadWrite.All` **musi zatwierdzić administrator** danej firmy. Komunikat „Need admin approval” oznacza właśnie to.
- Pracownicy z innej organizacji niż ta, w której zarejestrowano aplikację, też mogą potrzebować zgody swojego administratora (aplikacja bez weryfikacji wydawcy).
- Administrator może zatwierdzić aplikację linkiem:
  `https://login.microsoftonline.com/organizations/adminconsent?client_id=TWÓJ_CLIENT_ID&redirect_uri=https://thebosapp.github.io/thebos-app/`

## B. Pierwsze logowanie i nowe urządzenie

1. Zainstaluj aplikację na pierwszym urządzeniu, uruchom z ikony, **Zaloguj przez Microsoft**. Pierwsze urządzenie jest zatwierdzane automatycznie; dotychczasowe dane z tego urządzenia trafiają na konto.
2. Na tym urządzeniu: przycisk na dole ekranu → **Kod logowania na nowe urządzenie** → **Wygeneruj nowy kod** (ważny 10 minut, 5 prób).
3. Na drugim urządzeniu: zainstaluj, zaloguj się **tym samym** kontem → ekran **Potwierdź nowe urządzenie** → wpisz kod.
4. Lista **Powiązane urządzenia** → **Odłącz** usuwa urządzenie; wróci tylko z nowym kodem.
5. Awaryjnie (brak jakiegokolwiek zatwierdzonego urządzenia): w OneDrive otwórz **Aplikacje → The BOS** i usuń `user-profile.json`. Następne logowanie zatwierdzi urządzenie (listę firm trzeba dodać ponownie z zaproszeń).

## C. Właściciel firmy

1. Panel konta → **Utwórz firmę** → nazwa → miejsce danych:
   - **Folder OneDrive:** wybierz folder nadrzędny albo wklej link udostępniania;
   - **Witryna SharePoint:** wyszukaj witrynę i bibliotekę dokumentów;
   - **Serwer firmowy:** adres HTTPS API (patrz `company-server.md`).
2. **Dane na start:** pusta firma albo kopia firmy, którą masz w bieżącej przestrzeni.
3. Nadaj dostęp pracownikom:
   - OneDrive: onedrive.com → folder **The BOS - nazwa - …** → **Udostępnij** → e-maile pracowników → **Może edytować** → Wyślij;
   - SharePoint: otwórz witrynę → ⚙ **Uprawnienia witryny** → **Dodaj członków** (z prawem edycji).
4. W aplikacji: **Kod i link zaproszenia** → skopiuj i wyślij pracownikom.

## D. Pracownik

1. Otwórz link zaproszenia (albo https://thebosapp.github.io/thebos-app/), zainstaluj aplikację i zaloguj się swoim kontem Microsoft. Na iPhonie najpierw naciśnij **Kopiuj kod zaproszenia** na ekranie instalacji.
2. Panel konta → **Dołącz do firmy** → wklej kod lub link → **Dołącz**. Jeśli pojawi się **Nadaj dostęp**, naciśnij, wyraź zgodę i powtórz.
3. **Aktywna przestrzeń** przełącza między **Konto osobiste** a firmami. Na ekranie startowym BOS po naciśnięciu „The BOS” widać **Firmy w tej przestrzeni**.
4. **Opuść firmę** usuwa ją z Twojej listy (pliki firmy zostają).

## Ważne ograniczenia

- Kod nowego urządzenia to blokada w aplikacji, a nie zabezpieczenie po stronie Microsoft. Włącz na kontach **weryfikację dwuetapową (MFA)**.
- Kto ma dostęp do folderu firmy, może czytać i zmieniać **wszystkie** jej dane (w tym płace i konta w aplikacji). Role w aplikacji tego nie ograniczają. Udostępniaj tylko zaufanym osobom.
- Gdy dwie osoby zmienią różne rzeczy, zmiany są łączone. Gdy to samo pole, zostaje wersja z urządzenia, które wysyła później.
- Microsoft może co 24 godziny poprosić o ponowne zalogowanie (przycisk **Zaloguj ponownie**).
- Pamięć przeglądarki mieści ok. 5 MB danych na przestrzeń, więc dużo zdjęć szybko ją zapełni.
