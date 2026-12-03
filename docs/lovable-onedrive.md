# Polecenie dla Lovable: firmowy OneDrive i kody dla pracowników

Wklej całość w edytorze Lovable.

---

Zbuduj w The BOS organizacje z danymi zapisywanymi na firmowym OneDrive właściciela. Nie zmieniaj `public/bos.html`
bez uzgodnienia. Aplikacja działa też z GitHub Pages (https://thebosapp.github.io/thebos-app/), więc całą logikę
serwerową zrób jako funkcje Lovable Cloud z CORS ograniczonym do tego adresu i adresu Lovable.

1. Organizacje: tabele organizacji, członków (role: właściciel, HR, biuro, kierownik, pracownik) i zaproszeń.
   Dostęp pilnowany po stronie serwera (RLS).
2. Podłączenie OneDrive (obowiązkowe dla twórcy organizacji, zanim zacznie pracę): OAuth Microsoft identity platform,
   authorization code z PKCE, aplikacja single-tenant, uprawnienia delegowane Files.ReadWrite, offline_access, User.Read.
   Client secret tylko w Secrets; refresh token szyfrowany, nigdy w przeglądarce. Pokaż właścicielowi adres powrotny
   (redirect URI) do wpisania w Entra. Obsłuż wygaśnięcie klucza i ponowne łączenie.
3. Kody zaproszeń: tworzy HR lub właściciel, z wybraną rolą. Losowe (min. 10 znaków), jednorazowe, ważne 72 godziny,
   w bazie tylko skrót, limit prób, możliwość unieważnienia. Pracownik nie potrzebuje konta Microsoft: wpisuje kod
   w zainstalowanej aplikacji i ustawia hasło lub PIN powiązany z kontem. Usunięcie pracownika natychmiast odbiera dostęp.
4. Dane: pliki i dane firmy w folderze "The BOS" na podłączonym OneDrive; pracownicy dostają je wyłącznie przez funkcje
   serwera, zgodnie z rolą. Synchronizuj pojedyncze rekordy z wykrywaniem konfliktów (ETag), a nie całe bloki
   "ostatni wygrywa". Offline: kolejka zmian na urządzeniu (IndexedDB), wysyłka po połączeniu.
5. Migracja: nie kasuj istniejących danych lokalnych ani `sync_items`; przenieś je po potwierdzeniu właściciela.
6. Pokaż, gdzie leży każda kopia danych. Jeśli coś (konta, role, kody) musi zostać w bazie Lovable Cloud, napisz to wprost.
7. W ekranie `src/components/OneDriveGuide.tsx` podmień informację "w przygotowaniu" dopiero, gdy połączenie działa.
