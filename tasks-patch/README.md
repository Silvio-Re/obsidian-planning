# Tasks Duration Suggest

Adds duration suggestions (`⏱️ 15m`, `⏱️ 0.5h`, …) to the **Obsidian Tasks plugin's auto-suggest popup** — the one that proposes dates, priorities and recurrence while you type a task.

```
- [ ] write report ⏱️          → type the symbol alone → pick a typical value →  - [ ] write report ⏱️ 0.5h
- [ ] write report 0.5h        → type "0.5h", press Enter →  - [ ] write report ⏱️ 0.5h
```

Works entirely inside the existing Tasks popup; dates, priorities and everything else keep working exactly as before. Not on the community directory — install manually.

## Quick install (no build needed)

1. Copy `main.js` and `manifest.json` into `<vault>/.obsidian/plugins/tasks-duration-suggest/`
2. Restart Obsidian, then enable **Tasks Duration Suggest** in Settings → Community plugins.
3. Requires the **Tasks** plugin, enabled. The two plugins can be enabled in any order; this plugin attaches automatically (re-checking every 30 s), and the command `Re-attach to the Tasks auto-suggest` forces an immediate re-attach.

## Usage

- **No need to type `⏱️`**: on any task line where the Tasks popup is already open and the line has no duration yet, an extra **`⏱️ duration`** entry appears as the **second row**, right below Tasks' own `⏎` newline entry (Enter on an untouched popup still inserts a newline) and above its `🛫 start date` / `📅 due date` entries. Pick it and it inserts `⏱️ ` at the cursor, which immediately opens the preset list.
- Type the duration symbol `⏱️` on a task line → the popup immediately offers the typical values (default presets: `5m, 15m, 30m, 1h, 2h, 4h, 1j`); **Enter** inserts one, producing e.g. `⏱️ 30m`. Typing a partial value (`⏱️ 3`) filters the list.
- If the task line **already contains the symbol or a duration** (`⏱` followed by a number, anywhere on the line), nothing is proposed — same rule the Tasks plugin applies to its own emoji fields.
- Typing a bare duration (`0.5h`, `30m`, `30min`, `1h30`, `1h30min`, `1j`, `1 jour`, `2H`) without the symbol still offers `⏱️ <value>` as the first entry; **Enter** replaces what you typed.
- Units: hours (`1h`, `1,5h`, `1h30`), minutes (`30m`, `30mn`, `30min`) and days (`1j`, `1d`, `1 jour`, `1 journée`). Days are the largest unit; the planning dashboard reads `1j` as its `hoursPerDay` (7.8h). Weeks and months are not units.
- Bare numbers without a unit never trigger value suggestions ("call 3 clients" only gets the `⏱️ duration` field entry).
- Settings: change the symbol and the preset list.

## How it works (and why it may break on Tasks updates)

The Tasks plugin (8.x) registers one `EditorSuggestor` (`src/Suggestor/EditorSuggestorPopup.ts`). Both `onTrigger()` and `getSuggestions()` funnel through the private method `grabSuggestions(editor, file, line, settings)`.

This plugin finds that live instance among `app.workspace.editorSuggest.suggests` (identified by `plugin.manifest.id === 'obsidian-tasks-plugin'`, with a constructor-name fallback), wraps `grabSuggestions`, and appends entries shaped like Tasks' internal `SuggestInfo`:

```ts
{ suggestionType: 'match', displayText: '⏱️ 0.5h', appendText: '⏱️ 0.5h ',
  insertAt: <word start>, insertSkip: <word length>, taskItDependsOn: null }
```

Entries are typed `'match'`, so the `⏎` (newline) entry is dropped and **Enter** inserts the duration. The patch is fully reversible on unload (prototype methods are restored with `delete`, not shadowed). If Tasks changes shape, the plugin refuses to patch and shows a one-time notice instead of misbehaving.

Verified against the Tasks source at tag/main ≈ 8.2.x (Oct–Nov 2026).

## Project layout

```
main.js                 prebuilt, what Obsidian loads (canonical, tested artifact)
src/main.ts             editable source; must be kept in sync with main.js
manifest.json           Obsidian plugin manifest
test.js                 offline test suite — no dependencies needed (node test.js)
scripts/obsidian-stub.js  minimal 'obsidian' stub used by test.js
src/obsidian.d.ts       ambient 'obsidian' declaration so the TS sources check without the package
esbuild.config.mjs      optional bundler config if you prefer building from src/main.ts
package.json, tsconfig.json
```

## Development

```bash
npm install          # esbuild + typescript + obsidian typings
npm test             # offline test suite, runs without any install too (node test.js)
npm run build        # type-check src/main.ts, then bundle to main.js
npm run dev         # rebuild on change (unminified, inline sourcemap)
```

To iterate against a live vault, symlink or copy the repo folder into `<vault>/.obsidian/plugins/tasks-duration-suggest/` and toggle the plugin after each rebuild, or use the [hot-reload](https://github.com/pjeby/hot-reload) plugin.

**Important:** `main.js` here was hand-compiled from `src/main.ts` (the original build environment had no bundler). `main.js` is the tested artifact; if you edit the TypeScript, rebuild with `npm run build` and re-run `npm test`. Keep both files in sync.

## Checklist after a Tasks plugin update

1. `npm test` still passes (it tests this plugin in isolation).
2. In Tasks' repo, check `src/Suggestor/EditorSuggestorPopup.ts`: `grabSuggestions` still exists and `SuggestInfo` (`src/Suggestor/index.ts`) still has `displayText`, `appendText`, `insertAt`, `insertSkip`, `suggestionType`, `taskItDependsOn`.
3. Try the popup in your vault: type `0.5h` on a task line. If nothing appears, run the `Re-attach` command, reload, and check the console for the shape-mismatch notice.

## Known limitations

- The cursor must be in the task description area — Tasks' own `canSuggestForLine` gate. Durations typed *after* existing `📅`/`⏳` fields won't pop up (same rule Tasks applies to itself).
- Entries injected here are not counted against Tasks' `autoSuggestMaxItems`; the popup may slightly exceed it (it scrolls).
- The `⏱️` value lands in the task description as plain text. To filter on it: `filter by function task.description.includes("⏱️")`.
- The patch composes with other plugins that wrap the same method, but ordering is unspecified.

## License

MIT — see LICENSE.
