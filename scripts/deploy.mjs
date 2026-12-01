#!/usr/bin/env node
// deploy.mjs — paste the built artifacts into local Obsidian notes.
//
// The dashboard is not a plugin: it ships as two dataviewjs bundles that must be pasted
// into a note. Two targets:
//
//   default   one note holding both artifacts, an H1 per artifact (planning, then daily).
//             Default path: /home/silvio/Documents/Perso/vault/planning dev.md
//   --daily   the daily bundle alone, for the shared note that daily notes embed with
//             ![[Daily Planning]]. Default path:
//             /home/silvio/Documents/Perso/vault/Ressources/Informatique/Templates Obsidian/Daily Planning.md
//
//   npm run deploy                     # build, then write the default note
//   npm run deploy:daily               # build, then write the shared daily note
//   npm run deploy -- --out <path>     # write another note (same mode)
//   npm run deploy -- --dry-run        # print the plan, write nothing
//   npm run deploy -- --check          # exit 1 when the note is out of date
//
// The notes are fully generated: hand edits are lost on the next deploy.

import { readFileSync, writeFileSync, renameSync, existsSync, unlinkSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Targets in the user's vault. Override with --out or the environment variables below.
const DEFAULT_OUT = '/home/silvio/Documents/Perso/vault/planning dev.md';
const DEFAULT_DAILY_OUT =
  '/home/silvio/Documents/Perso/vault/Ressources/Informatique/Templates Obsidian/Daily Planning.md';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const check = args.includes('--check');
const dailyOnly = args.includes('--daily');
const outIdx = args.indexOf('--out');
const fallback = dailyOnly
  ? (process.env.PLANNING_DEPLOY_DAILY_NOTE || DEFAULT_DAILY_OUT)
  : (process.env.PLANNING_DEPLOY_NOTE || DEFAULT_OUT);
const out = resolve(
  outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : fallback
);

const fail = (m) => { console.error(`deploy failed: ${m}`); process.exit(1); };

// package.json is the source of truth for the version stamped into both artifacts.
let version;
try {
  version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
} catch (e) {
  fail(`cannot read package.json: ${e.message}`);
}
if (!version) fail('package.json has no version');

// Read one artifact and refuse anything that is not a complete, freshly built bundle:
// a missing fence or a version stamp that disagrees with package.json means the file on
// disk was not produced by the current build, and pasting it would ship stale code.
function readArtifact(name) {
  const p = resolve(root, name);
  if (!existsSync(p)) fail(`${name} missing — run \`npm run build\``);
  const md = readFileSync(p, 'utf8');
  if (!md.startsWith('```dataviewjs\n')) fail(`${name} does not start with a dataviewjs fence — run \`npm run build\``);
  const stamp = md.match(/obsidian-planning v([0-9.]+)/);
  if (!stamp) fail(`${name} has no version stamp — run \`npm run build\``);
  if (stamp[1] !== version) fail(`${name} is stamped v${stamp[1]} but package.json says v${version} — run \`npm run build\``);
  if (!md.trimEnd().endsWith('```')) fail(`${name} does not end with a closing fence — run \`npm run build\``);
  return md.trimEnd() + '\n';
}

const planning = dailyOnly ? null : readArtifact('planning.md');
const daily = readArtifact('daily.md');

// Default mode: one H1 per artifact, in the order the dashboard is meant to be read.
// Daily mode: the daily bundle alone, no heading, so it can be embedded as a shared note.
const note = dailyOnly ? daily : `# planning\n\n${planning}\n# daily\n\n${daily}`;
const bytes = Buffer.byteLength(note, 'utf8');
const label = dailyOnly ? 'daily note' : 'note';

if (dry) {
  console.log(`DRY RUN — would write ${out} (${label}, v${version}, ${bytes} bytes)`);
  if (!dailyOnly) console.log(`  # planning  ← planning.md (${Buffer.byteLength(planning, 'utf8')} bytes)`);
  console.log(`  ${dailyOnly ? '' : '# daily     '}← daily.md (${Buffer.byteLength(daily, 'utf8')} bytes)`);
  process.exit(0);
}

const current = existsSync(out) ? readFileSync(out, 'utf8') : null;
// Compare with normalized line endings: the vault lives on a Windows share and Obsidian
// may rewrite CRLF, which must not count as a change.
const same = current != null && current.replace(/\r\n/g, '\n') === note;

if (check) {
  if (current == null) fail(`${out} does not exist`);
  if (!same) fail(`${out} is out of date — run \`npm run deploy${dailyOnly ? ':daily' : ''}\``);
  console.log(`up to date: ${out} (v${version}, ${bytes} bytes)`);
  process.exit(0);
}

if (same) {
  console.log(`unchanged: ${out} (v${version}, ${bytes} bytes)`);
  process.exit(0);
}

// Write atomically: a temp file next to the target, then rename, so Obsidian's file
// watcher never sees a half-written note.
const dir = dirname(out);
if (!existsSync(dir)) fail(`target directory does not exist: ${dir}`);
const tmp = resolve(dir, `.${basename(out)}.tmp-${process.pid}`);
try {
  writeFileSync(tmp, note);
  renameSync(tmp, out);
} catch (e) {
  try { unlinkSync(tmp); } catch { /* best effort: the rename already failed */ }
  fail(`cannot write ${out}: ${e.message}`);
}
if (readFileSync(out, 'utf8') !== note) fail(`written note does not match ${out}`);

console.log(`deployed v${version} → ${out} (${bytes} bytes)`);
if (dailyOnly) {
  console.log('  daily     ← daily.md');
} else {
  console.log('  # planning  ← planning.md');
  console.log('  # daily     ← daily.md');
}
