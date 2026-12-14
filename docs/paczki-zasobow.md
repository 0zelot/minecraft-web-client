# Paczki zasobów serwera w kliencie przeglądarkowym

Klient obsługuje paczki zasobów serwera jak oficjalny klient 1.20.3+: kilka paczek naraz (po UUID), dodawanie i usuwanie w fazie konfiguracji i w trakcie gry, sprawdzanie SHA-1 oraz te same odpowiedzi dla serwera. Kod: `src/nightland/resourcePacks/`.

## Co dzieje się po wysłaniu paczki

1. Adres musi zaczynać się od `http://` lub `https://`. Inny adres → `INVALID_URL`.
2. Pytanie do gracza (ustawienie **Paczki zasobów serwera**):
   - **Pytaj** – pokazuje okno z tekstem serwera (`resource-pack-prompt`), źródłem i informacją, czy paczka jest wymagana;
   - **Zawsze pobieraj** – bez pytania;
   - **Nigdy** – odmawia bez pytania (`DECLINED`), ale o paczkę wymaganą i tak zapyta.

   Odpowiedź jest zapamiętywana, tak jak w oficjalnym kliencie. Gracz zmienia ją w Ustawieniach. Odrzucenie paczki wymaganej rozłącza gracza. Jeśli serwer sam wyrzuci gracza w ciągu 1,5 s, gracz zobaczy jego komunikat.
3. Po akceptacji klient wysyła `ACCEPTED`, a potem pobiera paczkę. Najpierw sprawdza pamięć przeglądarki (IndexedDB, klucz = SHA-1). Jeśli paczki tam nie ma, pobiera ją bezpośrednio, a w razie blokady CORS przez proxy `/rp` (niżej). Gdy serwer podał SHA-1, a suma się nie zgadza → `FAILED_DOWNLOAD`. Przy zgodnej sumie → `DOWNLOADED`.
4. Klient czeka, aż pobiorą się wszystkie paczki, i przebudowuje tekstury jeden raz. Wysyła `SUCCESSFULLY_LOADED`, a dla paczki, której nie da się użyć (np. brak `pack.mcmeta`), `FAILED_RELOAD`. Paczka wysłana później jest nakładana wyżej.
5. Paczka usunięta lub zastąpiona, zanim została nałożona, dostaje `DISCARDED`.

Gdy serwer rozłączy gracza po nieudanym pobraniu, ekran rozłączenia pokazuje komunikat serwera i pod nim przyczynę po stronie klienta (np. „brak nagłówków CORS”, „suma SHA-1 się nie zgadza”).

## Konfiguracja Purpura (server.properties)

```properties
resource-pack=https://pliki.nightland.pl/paczki/nightland-1.0.zip
resource-pack-sha1=<40 znaków sha1sum paczki>
require-resource-pack=true
resource-pack-prompt={"text":"Paczka NightLand: nowe tekstury","color":"gold"}
```

- **Zawsze podawaj SHA-1** (`sha1sum nightland-1.0.zip`). Bez niego klient nie sprawdza paczki i nie zapisuje jej w pamięci przeglądarki, więc pobiera ją przy każdym wejściu.
- Przy zmianie paczki zmień plik **i** SHA-1, najlepiej też nazwę pliku. Wtedy przeglądarka nie poda starej wersji z cache HTTP.
- Limit klienta: 250 MB na paczkę, jak w oficjalnym kliencie.

## CORS: nagłówki na serwerze z paczką

Oficjalny klient pobiera paczkę bez ograniczeń. Strona w przeglądarce może odczytać plik z innej domeny tylko wtedy, gdy ta domena na to pozwala nagłówkiem `Access-Control-Allow-Origin`. Bez niego pobieranie kończy się błędem, a przeglądarka nie podaje przyczyny.

Paczka na własnym serwerze z nginx:

```nginx
location /paczki/ {
    # strona klienta; "*" też działa, bo paczka jest publiczna
    add_header Access-Control-Allow-Origin "https://graj.nightland.pl" always;
}
```

Wystarczy zwykłe `GET` bez ciasteczek i własnych nagłówków. Przeglądarka nie wysyła przy nim zapytania `OPTIONS`, a `Content-Length` (pasek postępu) jest dostępny bez dodatkowych nagłówków.

Sprawdzenie:

```sh
curl -sI -H 'Origin: https://graj.nightland.pl' https://pliki.nightland.pl/paczki/nightland-1.0.zip | grep -i access-control
```

### Strona https, paczka http

Strona działa przez `https://`, więc przeglądarka nie pobierze paczki z adresu `http://` (mixed content). Klient wtedy od razu próbuje przez proxy `/rp`. Proxy pobierze paczkę tylko przy `RESOURCE_PACK_ALLOW_HTTP=true`. Lepiej podawać adres `https://`.

## Pobieranie przez proxy (`/rp`) – gdy nagłówków nie da się dodać

Jeśli paczka leży na hostingu, w którym nie można ustawić nagłówków, proxy NightLand może ją pobrać za klienta:

```env
RESOURCE_PACK_ALLOWED_HOSTS=pliki.example.com,cdn.example.net
RESOURCE_PACK_ALLOW_HTTP=false
RESOURCE_PACK_MAX_MB=250
RESOURCE_PACK_RATE_PER_MIN=10
```

- Proxy pobiera wyłącznie z hostów z listy, także po przekierowaniach (najwyżej 3). Przyjmuje tylko `https` (`http` po włączeniu `RESOURCE_PACK_ALLOW_HTTP`) i odrzuca adresy z loginem lub hasłem. Nie da się go więc użyć do sięgania gdzie indziej.
- Pusta lista wyłącza `/rp` (odpowiedź 404). Klient pokazuje wtedy graczowi, że host paczki nie pozwala na pobieranie z przeglądarki.
- Limity na IP gracza: jedno pobieranie naraz i `RESOURCE_PACK_RATE_PER_MIN` na minutę.
- Proxy niczego nie sprawdza ani nie zapisuje. Sumę SHA-1 i tak sprawdza klient.
- Adres `/rp` widziany przez klienta: `server.resourcePackProxyUrl` w `config.json` (zmienna `RESOURCE_PACK_PROXY_URL`, domyślnie `/rp`, `off` wyłącza).

Klient najpierw próbuje pobrać paczkę bezpośrednio, a po blokadzie CORS przez `/rp`. Host bez CORS dostaje więc dwa żądania: odpowiedź na pierwsze przeglądarka odrzuca, drugie wysyła proxy.

## Pamięć przeglądarki

- IndexedDB `nightland-resource-packs`, klucz to SHA-1. Każdy wpis jest sprawdzany ponownie przy odczycie, uszkodzony zostaje usunięty.
- Do 512 MB i 8 paczek. Najdawniej używane wypadają pierwsze.
- Ustawienia → **Zapisane paczki zasobów** → **Wyczyść**.
- Gdy IndexedDB jest niedostępne (np. tryb prywatny w niektórych przeglądarkach), paczka jest pobierana przy każdym wejściu.

## Testy

- `src/nightland/resourcePacks/*.test.ts` (vitest): SHA-1, cache, pobieranie z fallbackiem i komunikatami proxy oraz cała maszyna stanów: statusy, pytanie, kolejność, usuwanie, podmiana, błędy nakładania.
- `e2e/nightland.spec.ts` (Playwright): paczka w fazie konfiguracji z tekstem serwera, sprawdzenie tekstury w rendererze, ponowne wejście z pamięci przeglądarki bez pytania i bez pobierania, host bez CORS przez `/rp`, zła suma SHA-1, odrzucenie paczki wymaganej. Serwer testowy: `scripts/nightland/testResourcePacks.mjs`.
