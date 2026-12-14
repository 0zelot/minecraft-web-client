# Okna serwera (dialogi 1.21.6+) w kliencie przeglądarkowym

Klient obsługuje okna dialogowe serwera tak jak oficjalny klient. Działają w fazie konfiguracji (np. logowanie przed wejściem do gry) i w trakcie gry. Okna są wyświetlane w stylu NightLand. Kod: `src/nightland/dialogs/` (model, logika, sieć) i `src/react/nightland/Dialog*.tsx` (wygląd).

## Co jest obsługiwane

| Element | Obsługa |
| --- | --- |
| Typy | `notice`, `confirmation`, `multi_action`, `dialog_list` (lista lub tag `#…`), `server_links` |
| Treść | `plain_message` (komponenty tekstowe z kolorami, formatowaniem i `click_event`), `item` (ikona z paczki zasobów, liczba, opis) |
| Pola | `text` (`max_length`, `multiline` z `max_lines` i `height`, `initial`, `label_visible`), `boolean` (`on_true` / `on_false`), `single_option` (lista rozwijana), `number_range` (suwak, `step`, `label_format`) |
| Akcje | `open_url` (z pytaniem: Otwórz / Kopiuj / Anuluj, tylko http/https), `run_command`, `suggest_command` (otwiera czat z wpisanym poleceniem), `copy_to_clipboard`, `change_page` (bez działania, jak w grze), `show_dialog` (po ID z rejestru lub w treści), `custom`, `dynamic/custom`, `dynamic/run_command` |
| Pola okna | `can_close_with_escape`, `after_action` (`close`, `none`, `wait_for_response`), `external_title`, `pause` (w grze wieloosobowej nie ma czego pauzować, tak jak w oficjalnym kliencie) |
| Rejestr | okna z `registry_data` (`minecraft:dialog`): `show_dialog` w grze może podać numer okna w rejestrze; tagi `#minecraft:pause_screen_additions` (przycisk w menu gry) i `#minecraft:quick_actions` (klawisz **G**); linki z pakietu `server_links` (przycisk „Linki serwera” w menu gry) |

Escape wykonuje akcję anulowania danego typu okna: przycisk `notice`, `no` dla `confirmation`, `exit_action` dla pozostałych. Potem zamyka okno. Jeśli okno ma `can_close_with_escape: false`, Escape nic nie robi. Nowe `show_dialog` zastępuje bieżące okno, a `clear_dialog` je zamyka. Okno z fazy konfiguracji zamyka się po wejściu do gry, tak samo jak w oficjalnym kliencie.

Przy `wait_for_response` klient pokazuje „Czekam na odpowiedź serwera…”. Po 5 s pojawia się przycisk „Wróć”.

## Logowanie przez okno (plugin) i `/login`

Plugin może pokazać okno już w fazie konfiguracji, zanim gracz wejdzie do świata. Przycisk z akcją `dynamic/custom` wysyła wtedy pakiet `custom_click_action` z identyfikatorem akcji i obiektem NBT. W tym obiekcie są pola z `additions` oraz wartości pól okna:

- `text` i `single_option` jako tekst,
- `boolean` jako bajt 0/1,
- `number_range` jako float.

Przykład: `{"version": 1, "password": "tajne123", "remember": 1b}`. Plugin sprawdza hasło i kończy konfigurację albo wysyła nowe okno, np. z błędem.

Zamiast tego można użyć `dynamic/run_command` z szablonem `/login $(password)`. Polecenia działają dopiero w grze, więc okno z taką akcją trzeba wysłać po wejściu do świata. W fazie konfiguracji klient pokaże w oknie, że polecenia nie da się wykonać.

**Uwaga do protokołu:** w `custom_click_action` serwer czyta NBT poprzedzone długością (VarInt, maks. 65 536 bajtów). Biblioteka minecraft-data opisuje to pole błędnie, jako opcjonalne NBT bez długości, przez co serwer wyrzucałby gracza po kliknięciu. Klient nadpisuje ten pakiet (`src/nightland/dialogs/nbtWire.ts`). Format sprawdzono z ViaVersion i potwierdzają go testy (jednostkowe i e2e).

## Okno, którego nie da się wyświetlić

Gdy serwer przyśle okno w złym formacie, klient go nie pomija. Gracz widzi okno „Nie można wyświetlić okna serwera” z przyczyną i miejscem błędu, np. `Błędny format okna (dialog.title): missing text component`. Ten sam opis trafia do konsoli przeglądarki. Pozycje listy `dialog_list`, których nie da się otworzyć, są wypisane w oknie pod przyciskami.

## Podgląd okien (`?dialogPreview`)

Strona `https://graj.nightland.pl/?dialogPreview` (lokalnie `http://localhost:3000/?dialogPreview`) pokazuje okno napisane w JSON, w tym samym formacie co `data/<przestrzeń>/dialog/*.json` w paczce danych. Okno wygląda tak, jak zobaczy je gracz, i działa na bieżąco. Pod nim widać, co klient wysłałby po kliknięciu przycisku: identyfikator, obiekt i bajty NBT dla `custom`, albo polecenie. Nic nie jest wysyłane na serwer. Gotowe przykłady obejmują każdy typ okna, każde pole i każdą akcję. Błąd formatu jest pokazany razem ze ścieżką do pola.

## Tłumaczenia

Teksty okien wysłane przez serwer są pokazywane bez zmian. Domyślne klucze gry używane w oknach (`gui.ok`, `gui.yes`, `gui.back`, `options.generic_value`, nazwy linków serwera itp.) mają polskie teksty w `src/nightland/lang/game.ts`. Można tam dopisać inne klucze. Komponent `{"translate": "…", "fallback": "…"}` z nieznanym kluczem pokazuje `fallback`.

## Testy

- `src/nightland/dialogs/dialogs.test.ts` (vitest) sprawdza każdy typ, treść, pole i akcję, wartości domyślne, błędy formatu, szablony, zawartość `dynamic/custom` i bajty `custom_click_action` w obu stanach połączenia oraz rejestr, tagi i linki.
- `e2e/nightland.spec.ts` uruchamia serwer testowy (`scripts/nightland/testDialogs.mjs`), który dla nicków `Dialog_*` wysyła okna i wyrzuca gracza z opisem tego, co dostał:
  - logowanie w fazie konfiguracji,
  - sklep z rejestru po numerze z `dynamic/run_command`,
  - `show_dialog` po ID z treścią `item` i Escape,
  - okno w złym formacie,
  - podgląd JSON.
