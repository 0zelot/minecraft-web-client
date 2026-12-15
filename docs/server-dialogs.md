# Server dialogs (1.21.6+) in the browser client

The client handles the server's dialogs like the official client. They work in the configuration phase (e.g. logging in before joining the world) and during the game. Dialogs are shown in the NightLand style. Code: `src/nightland/dialogs/` (model, logic, network) and `src/react/nightland/Dialog*.tsx` (view).

## What is supported

| Element | Support |
| --- | --- |
| Types | `notice`, `confirmation`, `multi_action`, `dialog_list` (a list or a `#…` tag), `server_links` |
| Body | `plain_message` (text components with colours, formatting and `click_event`), `item` (icon from the resource pack, count, description) |
| Inputs | `text` (`max_length`, `multiline` with `max_lines` and `height`, `initial`, `label_visible`), `boolean` (`on_true` / `on_false`), `single_option` (dropdown), `number_range` (slider, `step`, `label_format`) |
| Actions | `open_url` (with a question: Open / Copy / Cancel, http/https only), `run_command`, `suggest_command` (opens the chat with the command typed in), `copy_to_clipboard`, `change_page` (does nothing, like in the game), `show_dialog` (by registry id or inline), `custom`, `dynamic/custom`, `dynamic/run_command` |
| Dialog fields | `can_close_with_escape`, `after_action` (`close`, `none`, `wait_for_response`), `external_title`, `pause` (there is nothing to pause in multiplayer, as in the official client) |
| Registry | dialogs from `registry_data` (`minecraft:dialog`): `show_dialog` in play can give the index of a dialog in the registry; the tags `#minecraft:pause_screen_additions` (a button in the pause menu) and `#minecraft:quick_actions` (the **G** key); links from the `server_links` packet (a server links button in the pause menu) |

Escape runs the cancel action of the dialog type: the `notice` button, `no` for `confirmation`, `exit_action` for the others. Then it closes the dialog. With `can_close_with_escape: false`, Escape does nothing. A new `show_dialog` replaces the current dialog, and `clear_dialog` closes it. A dialog of the configuration phase closes on joining the world, as in the official client.

With `wait_for_response` the client shows that it is waiting for the server's answer. After 5 s a back button appears.

## Login with a dialog (plugin) and `/login`

A plugin can show a dialog already in the configuration phase, before the player joins the world. A button with a `dynamic/custom` action then sends a `custom_click_action` packet with the id of the action and an NBT compound. The compound holds the fields of `additions` and the values of the dialog's inputs:

- `text` and `single_option` as a string,
- `boolean` as a byte 0/1,
- `number_range` as a float.

Example: `{"version": 1, "password": "secret123", "remember": 1b}`. The plugin checks the password and finishes the configuration, or sends a new dialog, e.g. with an error.

`dynamic/run_command` with the template `/login $(password)` works instead. Commands only work in the game, so a dialog with such an action has to be sent after joining the world. In the configuration phase the client shows in the dialog that the command cannot be run.

**Protocol note:** in `custom_click_action` the server reads NBT prefixed with its length (VarInt, at most 65,536 bytes). minecraft-data describes the field wrongly, as optional NBT without a length, which would make the server kick the player on a click. The client overrides that packet (`src/nightland/dialogs/nbtWire.ts`). The format was checked against ViaVersion and is covered by tests (unit and e2e).

## A dialog that cannot be shown

When the server sends a dialog in a wrong format, the client does not drop it. The player sees a dialog saying that the server's dialog cannot be shown, with the reason and the place of the error, e.g. `Błędny format okna (dialog.title): missing text component`. The same text goes to the browser console. Entries of a `dialog_list` that cannot be opened are listed in the dialog under the buttons.

## Dialog preview (`?dialogPreview`)

The page `https://graj.nightland.pl/?dialogPreview` (locally `http://localhost:3000/?dialogPreview`) shows a dialog written in JSON, in the same format as `data/<namespace>/dialog/*.json` in a data pack. The dialog looks like the player will see it and works live. Under it the page shows what the client would send on a button click: the id, the compound and the NBT bytes for `custom`, or the command. Nothing is sent to a server. The examples cover every dialog type, every input and every action. A format error is shown with the path to the field.

## Translations

Dialog texts sent by the server are shown as they are. The game's default keys used in dialogs (`gui.ok`, `gui.yes`, `gui.back`, `options.generic_value`, names of server links etc.) have Polish texts in `src/nightland/lang/game.ts`. Other keys can be added there. A component `{"translate": "…", "fallback": "…"}` with an unknown key shows its `fallback`.

## Tests

- `src/nightland/dialogs/dialogs.test.ts` (vitest) checks every type, body, input and action, the defaults, format errors, templates, the content of `dynamic/custom` and the bytes of `custom_click_action` in both connection states, and the registry, tags and links.
- `e2e/nightland.spec.ts` runs the stand-in server (`scripts/nightland/testDialogs.mjs`), which sends dialogs to `Dialog_*` nicks and kicks the player with a description of what it got:
  - login in the configuration phase,
  - a shop from the registry by index, with `dynamic/run_command`,
  - `show_dialog` by id with an `item` body, and Escape,
  - a dialog in a wrong format,
  - the JSON preview.
