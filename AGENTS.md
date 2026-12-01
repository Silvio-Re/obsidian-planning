# AGENTS.md

Rules for agents working in this repo.

## Working-tree default

Do **not** run `git commit`, `git push`, or `git tag` unless the user explicitly asks.

Leave new or changed code in the working tree. The sanctioned commit points are:

- `npm run release` / `npm run release -- --type patch|minor|major --ver 0.5.1` (the release workflow,
  implemented by `scripts/release.mjs` — gated, idempotent, atomic)
- an explicit user request such as *"ok now do the git stuff please"* or *"release v0.x"*

When one of those is triggered, do the git work as `release.mjs` / the request intends, then
stop and report what was committed. `release.mjs` enforces the preconditions (on main, up to date,
clean tree, tests passing, no duplicate tag), so it is safe to re-run.

## Version discipline

`package.json` is the single source of truth for the version. `planning.md` is generated from
`src/` by `scripts/build.js`, and its header is stamped with `package.json`'s version. Keep all
three in sync: bump `package.json` (+ `package-lock.json`), then `npm run build`. Do not hand-edit
`planning.md`.

## Release procedure

When the user asks for a release, do NOT hand-roll the git dance — `scripts/release.mjs`
(`npm run release`) already does it all, gated and atomically: bump `package.json` + lock,
`npm run build`, test the OLD bundle then the REBUILT one, one `chore: release vX.Y.Z`
commit, tag, push, `gh release create` with `planning.md` + `daily.md` as release assets.
The steps, in order:

1. **Auth pre-flight** (do this BEFORE the release, not at push time): `gh auth status` must
   show a logged-in account with scopes **`repo` + `workflow`**. This repo's history carries
   `.github/workflows/ci.yml`, so a push without `workflow` scope is rejected by GitHub with
   `refusing to allow an OAuth App to create or update workflow`. If the scope is missing,
   run `gh auth refresh -h github.com -s workflow` and brief the user exactly like this:
   *"a one-time code appears immediately; authorize it at https://github.com/login/device;
   then up to ~4 minutes of total silence is normal polling — do NOT abort; the
   confirmation appears only at the very end."* Aborting the command kills the poller and
   the new token is never written locally, even though the browser said success.
2. Write `.github/release-notes.md`: first line = title (becomes the release name
   `vX.Y.Z — <title>`), body = the changelog. Commit it (`docs: release notes for vX.Y.Z`).
3. `npm run release` — or `-- --type patch|minor|major`, `-- --ver x.y.z`, `-- --dry-run`,
   `-- --allow-dirty` (see the script header for semantics). Never force-push; the gates
   forbid a dirty/behind tree by design.
4. Report the release URL the script prints. Done — no manual `gh release create`, no
   manual asset upload, no manual tag.

## Build & test

- `npm test` runs a `pretest` hook that rebuilds and syntax-validates `planning.md`, then runs the
  test suite — you always test a fresh bundle. The suite is executed by `scripts/test-runner.js`,
  which auto-discovers every `test/*.test.js|.mjs` file and spawns each as its own process,
  failing if any exits non-zero. Discovery explicitly skips `test/harness/sandbox.mjs`, the
  runner itself, and any file under `test/harness/`, so a new `test/*.test.js` file is picked up
  automatically — nothing to register. Each test file is a plain Node script (built-in `assert`;
  `process.exit(0)` on success), not a `node --test` suite.
- A read-only CI gate lives at `.github/workflows/ci.yml` (GitHub Actions; Node 20 + 22 matrix).
  It runs `npm test` **and then** `git diff --exit-code -- planning.md daily.md`, so it fails if the
  generated artifacts are out of sync with `src/`. Keep `planning.md` / `daily.md` in sync after
  changing `src/` (`npm run build`), otherwise CI fails — never commit them stale.
- After a change to `src/`, run `npm run build` so `planning.md` reflects the latest source.

### Test flakiness (known)
- `test/completed_filter.test.js` intermittently fails when the full suite runs in parallel
  (`not ok ... test/completed_filter.test.js`, generic "test failed" — a child process is killed by
  resource contention, not an assertion error). It is stable in isolation. The pressure comes from
  `test/render_bundle.test.js` (heavy resvg PNG rendering). If it flakes, re-run; do not "fix" it as
  if it were a logic bug.

## Local deployment

`npm run deploy` rebuilds both artifacts and pastes them into ONE note, one H1 per artifact
(`# planning`, `# daily`). The default target is
`/media/sf_Documents/CERIB/Perso/vault/planning dev.md`; `--out <path>` (or
`PLANNING_DEPLOY_NOTE`) targets another note.

- The note is fully generated — never hand-edit it, the next deploy overwrites it.
- `npm run deploy -- --check` exits 1 when the note is out of date; `--dry-run` prints the plan
  and writes nothing.
- The script refuses a missing artifact, a bundle whose version stamp disagrees with
  `package.json` (run `npm run build` first), and a target directory that does not exist. It
  writes through a temp file and renames, so Obsidian never sees a half-written note.
- Deployment is local only: it never commits, tags, or pushes. The target lives outside the repo.

## Emoji

All emoji must use `\u{XXXXXX}` escapes (see `EMOJI_REFERENCE.md` and `src/constants.js`). Never
type literal emoji, and never use 4-digit `\uXXXX` surrogate pairs.

Every marker regex accepts an optional U+FE0F variation selector (`VS16` in `src/constants.js`).
Obsidian's Tasks plugin and emoji pickers write the stopwatch as `\u{23F1}\u{FE0F}`, and dropping
that tolerance silently breaks duration parsing: `ownDur` returns 0 and the 0.1h floor in
`chargeableHours` applies. `test/vs16.test.js` covers the marker, title and end-to-end cases.

## Rendering notes (Gantt)

- The Gantt is built as a single SVG string. Use SVG `<tspan>` for inline styling — never inject
  HTML like `<b>` inside an SVG `<text>` (it breaks rendering of subsequent rows). The execution
  list is HTML and may use `<b>`.
- `render/*.js` are DOM glue (they build strings, attach handlers, call `openTask`) and still can
  only run inside Obsidian. Their pure logic (tree building, sorting, zoom/pin math) is extracted
  into `src/render_model.js`, which imports only `constants.js` and `utils.js` — so that logic is
  now unit-testable directly, without bundling or a vm sandbox. Prefer importing `render_model.js`
  in new tests over reaching into the render modules. `render_model.js` is part of both artifacts
  (listed in `scripts/build.js`); keep its output byte-identical to before whenever you touch the
  render modules — `test/render_bundle.test.js` asserts exact HTML/SVG strings.
