// test/deploy.test.js — the local deployment recipe writes ONE note holding both artifacts,
// each under its own H1. Runs the real script against a temp target, never the vault.

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-test-'));
const note = path.join(tmpDir, 'planning dev.md');

const run = (...args) => spawnSync('node', [path.join(root, 'scripts', 'deploy.mjs'), ...args], {
  cwd: root,
  encoding: 'utf8',
});

// 1. --dry-run reports the plan and writes nothing.
let r = run('--out', note, '--dry-run');
assert.strictEqual(r.status, 0, r.stderr);
assert.ok(!fs.existsSync(note), 'dry run must not create the note');
assert.ok(/# planning/.test(r.stdout) && /# daily/.test(r.stdout), r.stdout);

// 2. A real deploy writes both sections, in order, with the artifact bodies verbatim.
r = run('--out', note);
assert.strictEqual(r.status, 0, r.stderr);
const written = fs.readFileSync(note, 'utf8');
const planning = fs.readFileSync(path.join(root, 'planning.md'), 'utf8').trimEnd();
const daily = fs.readFileSync(path.join(root, 'daily.md'), 'utf8').trimEnd();
assert.ok(written.startsWith('# planning\n\n```dataviewjs\n'), 'note must open with the planning heading and its fence');
assert.ok(written.includes(planning), 'planning bundle must be present verbatim');
assert.ok(written.includes(daily), 'daily bundle must be present verbatim');
assert.ok(written.indexOf('# planning') < written.indexOf('# daily'), 'planning must come before daily');
assert.ok(written.trimEnd().endsWith('```'), 'note must end with the daily closing fence');
assert.strictEqual(written.match(/^# planning$/gm).length, 1, 'exactly one planning heading');
assert.strictEqual(written.match(/^# daily$/gm).length, 1, 'exactly one daily heading');

// 3. --check passes on a fresh note and fails once it drifts.
r = run('--out', note, '--check');
assert.strictEqual(r.status, 0, r.stderr);
fs.appendFileSync(note, '\nstale\n');
r = run('--out', note, '--check');
assert.notStrictEqual(r.status, 0, 'check must fail on a stale note');
assert.ok(/out of date/.test(r.stderr), r.stderr);

// 4. Redeploying restores the exact generated content.
r = run('--out', note);
assert.strictEqual(r.status, 0, r.stderr);
assert.strictEqual(fs.readFileSync(note, 'utf8'), written);

// 5. A missing target directory is refused, not created.
r = run('--out', path.join(tmpDir, 'missing', 'note.md'));
assert.notStrictEqual(r.status, 0, 'deploy must refuse a missing directory');
assert.ok(/target directory does not exist/.test(r.stderr), r.stderr);

// 6. A CRLF copy of the same note still counts as up to date (Windows share).
fs.writeFileSync(note, written.replace(/\n/g, '\r\n'));
r = run('--out', note, '--check');
assert.strictEqual(r.status, 0, r.stderr);

// 7. --daily writes the daily bundle alone (no headings), for the shared note.
const dailyNote = path.join(tmpDir, 'Daily Planning.md');
r = run('--daily', '--out', dailyNote);
assert.strictEqual(r.status, 0, r.stderr);
const dailyWritten = fs.readFileSync(dailyNote, 'utf8');
assert.strictEqual(dailyWritten, daily + '\n', 'daily note is the daily bundle verbatim');
assert.ok(!/^# (planning|daily)$/m.test(dailyWritten), 'daily note has no H1 headings');
r = run('--daily', '--out', dailyNote, '--check');
assert.strictEqual(r.status, 0, r.stderr);

// 8. --daily --dry-run lists only the daily artifact.
r = run('--daily', '--out', dailyNote, '--dry-run');
assert.strictEqual(r.status, 0, r.stderr);
assert.ok(!/planning\.md/.test(r.stdout), r.stdout);

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('deploy: all assertions passed');
process.exit(0);
