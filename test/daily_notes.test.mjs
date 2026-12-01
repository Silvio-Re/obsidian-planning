// test/daily_notes.test.mjs — end-to-end tests for the daily-note "Completed today" view.
//
// Three things are verified:
//   1. The bundled daily.md dashboard (rendered via the shared renderCompleted tree in onlyDate
//      mode) shows only the /Projets tasks completed on the daily note's date, grouped by project,
//      reusing the SAME grouped tree as the main dashboard (single source of truth).
//   2. The day is resolved from several candidates (own note title, hosting note for the
//      shared-note embed pattern, active file), in that order of trust.
//   3. extractCompletedTask (the pure helper shared by both the dashboard and the daily view)
//      parses completion metadata in the expected shape.

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runBundleDaily, findCompleted, walkTree } from './harness/sandbox.mjs';
import { extractCompletedTask } from '../src/parser.js';
import { CALENDAR, CLOCK, CHECK, PRIORITY, PRIORITY_RANK } from '../src/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Save a rendered daily tree to test/output/ for visual debugging (best-effort; never fails a test).
function writeArtifact(name, html) {
  try {
    const dir = path.join(__dirname, 'output');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), html);
  } catch (_) {}
}

console.log('Testing daily-note "Completed today" view (bundled daily.md)…\n');

const pages = [
  { file: { path: 'Projets/Formation.md', tasks: [
    { line: 1, completed: true, status: 'x', text: 'Formulaire ' + CALENDAR + ' 2026-09-15 ' + CLOCK + ' 1h ' + PRIORITY.P1 + ' ' + CHECK + ' 2026-09-15' },
    { line: 2, completed: true, status: 'x', text: 'Done yesterday ' + CHECK + ' 2026-09-14' },
    { line: 3, completed: false, status: ' ', text: 'Pending task ' + CALENDAR + ' 2026-09-20 ' + CLOCK + ' 2h' },
  ] } },
  { file: { path: 'Projets/Budget.md', tasks: [
    { line: 1, completed: true, status: 'x', text: 'Budget approved ' + CLOCK + ' 3h ' + CHECK + ' 2026-09-15' },
  ] } },
];

// --- (a) Filtered to a day that has completions: show only that day's tasks, grouped by project.
console.log('  daily note 2026-09-15 (partial-day filter)…');
{
  const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: '2026-09-15' });
  const html = findCompleted(root);
  assert.ok(html, 'completed tree rendered for a dated daily note');

  // Both projects are shown (group headers carry the project basename).
  assert.ok(html.includes('Formation'), 'Formation group shown');
  assert.ok(html.includes('Budget'), 'Budget group shown');
  // The two tasks completed on 2026-09-15 appear with their hours.
  assert.ok(html.includes('Formulaire (1h)'), 'Formation task (completed today) shown');
  assert.ok(html.includes('Budget approved (3h)'), 'Budget task (completed today) shown');
  // Completion date appended to each task row.
  assert.ok(html.includes('✅ 2026-09-15'), 'completion date shown on task rows');
  assert.ok(html.includes('crow'), 'task rows carry crow class');

  // Tasks completed on OTHER days (or never completed) are excluded.
  assert.ok(!html.includes('Done yesterday'), 'yesterday completion excluded from today');
  assert.ok(!html.includes('Pending task'), 'undone task excluded');

  // No own header: the embedding note provides the title, so the block must not repeat it.
  let sawHeader = false;
  walkTree(root, (el) => { if (el.text === 'Completed today') sawHeader = true; });
  assert.ok(!sawHeader, 'no "Completed today" header inside the block');

  writeArtifact('daily-notes.html', html);
  console.log('    PASS');
}

// --- (a2) In-progress ([/]) tasks are listed in the daily view, whatever the day.
console.log('  daily note: in-progress [/] tasks listed…');
{
  const wip = [
    { file: { path: 'Projets/Formation.md', tasks: [
      { line: 4, completed: false, status: '/', text: 'Rédiger le support ' + CLOCK + ' 2h ' + CALENDAR + ' 2026-10-01' },
      { line: 5, completed: false, status: ' ', text: 'Not started ' + CLOCK + ' 1h' },
    ] } },
  ];
  const root = runBundleDaily(wip, { today: '2026-09-15', dailyTitle: '2026-09-15' });
  let html = '';
  walkTree(root, (el) => { if (typeof el.innerHTML === 'string' && el.innerHTML.includes('class="prow"')) html = el.innerHTML; });
  assert.ok(html.includes('Rédiger le support') && html.includes('(2h)'), 'in-progress task listed');
  assert.ok(html.includes('2026-10-01'), 'due date shown');
  assert.ok(!html.includes('Not started'), 'open task [ ] not listed as in progress');
  assert.ok(html.includes('class="prow"') && html.includes('data-path="Projets/Formation.md"') && html.includes('data-line="4"'),
    'in-progress row is clickable (prow with data-path/data-line)');
  console.log('    PASS');
}

// --- (b) Filtered to a valid day with NO completions: show the empty state.
console.log('  daily note 2026-09-13 (no completions that day)…');
{
  const root = runBundleDaily(pages, { today: '2026-09-13', dailyTitle: '2026-09-13' });
  const html = findCompleted(root);
  assert.ok(html, 'completed section still rendered');
  assert.ok(html.includes('No completed tasks found.'), 'empty state shown for a day with no completions');
  assert.ok(!html.includes('crow'), 'no task rows rendered on an empty day');
  console.log('    PASS');
}

// --- (c) Filtered to a day with completions but no candidate is a date: show the hint.
console.log('  daily note "not-a-date" (not a dated note)…');
{
  const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: 'not-a-date' });
  const completed = findCompleted(root);
  assert.strictEqual(completed, null, 'no completed tree rendered for a non-dated note');
  let hint = null;
  walkTree(root, (el) => {
    const blob = el.text || el.innerHTML || '';
    if (!hint && blob.includes('YYYY-MM-DD') && blob.includes('dated daily note')) hint = blob;
  });
  assert.ok(hint, 'hint text shown for a non-dated note');
  assert.ok(hint.includes('embed'), 'hint explains the shared-note embed usage');
  console.log('    PASS');
}

// --- (c2) Shared-note embed: the block's own note is NOT dated (dv.current() resolves to the
// embedded shared note), and the day comes from the HOST note found via the workspace leaf.
console.log('  embedded shared note, host leaf = dated daily note 2026-09-15…');
{
  const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: 'Daily dashboard', hostTitle: '2026-09-15' });
  const html = findCompleted(root);
  assert.ok(html, 'completed tree rendered for an embedded block');
  assert.ok(html.includes('Formulaire (1h)'), 'host day task (completed 2026-09-15) shown');
  assert.ok(html.includes('Budget approved (3h)'), 'second project of the host day shown');
  assert.ok(!html.includes('Done yesterday'), 'other days excluded when embedded');
  console.log('    PASS');
}

// --- (c3) Active-file fallback: no leaf matches (container not attached yet), the day comes
// from app.workspace.getActiveFile().
console.log('  embedded shared note, no host leaf, active file = 2026-09-15…');
{
  const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: 'Daily dashboard', activeTitle: '2026-09-15' });
  const html = findCompleted(root);
  assert.ok(html, 'completed tree rendered via the active-file fallback');
  assert.ok(html.includes('Formulaire (1h)'), 'active file day task shown');
  assert.ok(!html.includes('Done yesterday'), 'other days excluded via the active-file fallback');
  console.log('    PASS');
}

// --- (c4) Candidate order: own title wins over the host leaf, and the host leaf wins over the
// active file — the most direct identification of the viewed day must take precedence.
console.log('  candidate precedence (own > host > active)…');
{
  // Own note is dated: it wins over a different dated host.
  {
    const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: '2026-09-15', hostTitle: '2026-09-14' });
    const html = findCompleted(root);
    assert.ok(html, 'completed tree rendered');
    assert.ok(!html.includes('Done yesterday'), 'own dated title wins over the host leaf');
  }
  // No dated own title: the host leaf wins over a different dated active file.
  {
    const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: 'Daily dashboard', hostTitle: '2026-09-15', activeTitle: '2026-09-14' });
    const html = findCompleted(root);
    assert.ok(html, 'completed tree rendered');
    assert.ok(!html.includes('Done yesterday'), 'host leaf wins over the active file');
    assert.ok(html.includes('Formulaire (1h)'), 'host day task shown');
  }
  console.log('    PASS');
}

// --- (c5) Embed whose host resolves nothing dated: hint, not a tree.
console.log('  embedded shared note, nothing dated anywhere…');
{
  const root = runBundleDaily(pages, { today: '2026-09-15', dailyTitle: 'Daily dashboard', activeTitle: 'random note' });
  assert.strictEqual(findCompleted(root), null, 'no completed tree when no candidate is a date');
  console.log('    PASS');
}

// --- (d) Empty when the /Projets pages have no completed tasks at all.
console.log('  daily note with no completed tasks anywhere…');
{
  const emptyPages = [
    { file: { path: 'Projets/Pure.md', tasks: [
      { line: 1, completed: false, status: ' ', text: 'Only active ' + CALENDAR + ' 2026-09-21 ' + CLOCK + ' 1h' },
    ] } },
  ];
  const root = runBundleDaily(emptyPages, { today: '2026-09-15', dailyTitle: '2026-09-15' });
  const html = findCompleted(root);
  assert.ok(html, 'completed section rendered');
  assert.ok(html.includes('No completed tasks found.'), 'empty state shown when nothing is completed');
  console.log('    PASS');
}

console.log('\nTesting extractCompletedTask (shared pure helper)…\n');

const t = extractCompletedTask({
  text: 'Formulaire de demande de formation ' + CALENDAR + ' 2026-09-15 ' + CLOCK + ' 1h ' + PRIORITY.P1 + ' ' + CHECK + ' 2026-09-15',
  path: 'Projets/Formation.md', file: 'Formation', line: 7,
});
assert.strictEqual(t.title, 'Formulaire de demande de formation', 'title stripped of metadata');
assert.strictEqual(t.dlStr, '2026-09-15', 'deadline parsed from 📅');
assert.strictEqual(t.hours, 1, 'duration parsed from ⏱ 1h');
assert.strictEqual(t.priority, PRIORITY_RANK[PRIORITY.P1], 'priority parsed from ⏫ (rank)');
assert.strictEqual(t.compDate, '2026-09-15', 'completion date parsed from ✅');
assert.strictEqual(t.path, 'Projets/Formation.md', 'path captured');
assert.strictEqual(t.line, 7, 'line captured');

// The shared helper output matches exactly the shape collectAll() pushes into the completion log,
// so the dashboard and the daily view agree on what "completed" means.
const expectedShape = {
  title: t.title, path: t.path, file: 'Formation', line: t.line,
  dlStr: t.dlStr, hours: t.hours, priority: t.priority, compDate: t.compDate,
};
assert.deepStrictEqual(t, expectedShape, 'extractCompletedTask shape matches the shared completion shape');
console.log('  extractCompletedTask: PASS\n');

console.log('All daily-notes tests passed!');
process.exit(0);
