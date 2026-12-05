# Serwer firmowy (opcja C)

The BOS nie dostarcza serwera. Jeśli firma ma własny, musi udostępnić pod adresem HTTPS:

| Żądanie | Odpowiedź |
| --- | --- |
| `GET {url}/records` | `200 {"records":[{"name":"x.json","eTag":"1","record":{…}}]}` |
| `PUT {url}/records/{name}` z `If-None-Match: *` (nowy) albo `If-Match: {eTag}` (zmiana), treść: `record` | `200 {"eTag":"2"}`; gdy warunek niespełniony: `412` |

`record` to `{"key": string, "value": string | null, "changedAt": string}`.

Wymagania:

- **Autoryzacja:** nagłówek `Authorization: Bearer <ID token Microsoft>`. Serwer musi sprawdzić podpis tokenu (klucze Microsoft), `aud` = Application (client) ID, `iss`, `exp`, a potem **własną listę dozwolonych osób** (`tid` + `oid`). Brak dostępu: `403`.
- **CORS:** `Access-Control-Allow-Origin: https://thebosapp.github.io`, metody `GET, PUT, OPTIONS`, nagłówki `Authorization, Content-Type, If-Match, If-None-Match`.
- Sprawdzenie `eTag` i zapis muszą być atomowe.
