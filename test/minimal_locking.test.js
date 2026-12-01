// test/minimal_locking.test.js — minimal-locking phase of computeSchedule.
//
// After the priority-correction loop converges, locks that the schedule no longer needs
// are released: removing a lock is accepted only when (a) no task that is currently on
// time turns late, and (b) no priority inversion reappears among the late tasks. A lock is
// never released while a kept lock depends on it (transitively).
//
// Three fixtures:
//   1. The reported 2026-12-01 pattern (two on-time P0s listed before weeks-late P1/P2):
//      every lock there is necessary, so the final order is stable and the phase releases
//      nothing — this doubles as the regression documentation for that behaviour.
//   2. A proxy lock: the correction locked task T by (priority, deadline) while the actual
//      inversion was between two other tasks; once that inversion is fixed by another
//      lock, T's front placement is redundant and the phase releases it.
//   3. Dependency safety: a lock pulled in as the dependency closure of a kept lock is
//      never released, and a released lock never re-lates its own dependent.

import assert from 'assert';
import { DateTime } from 'luxon';
import { computeSchedule, hasPriorityInversionAmongLate } from '../src/scheduler.js';

const today = DateTime.fromISO('2026-12-01'); // Tuesday
const SCHEDULE = { startHour: 9, hoursPerDay: 7.8 };

const mk = (title, dlISO, hours, priority, line, deps = [], id = null) => ({
  title, priority, duration: hours,
  deadline: DateTime.fromISO(dlISO),
  path: 'Projets/Fixture.md', line, deps, id,
});

const run = (items) => {
  const { sched } = computeSchedule(items, [], today, SCHEDULE);
  return sched;
};

console.log('Testing minimal locking (post-convergence lock release)...');

// --- (1) Reported 2026-12-01 pattern: all locks necessary, nothing released.
// Iteration 1 (pure EDF) makes the 1h + 0.25h P0s late behind a 70h P1/P2 backlog, so they
// are locked to the front and end up on time. Releasing any of the three locks either
// re-lates an on-time task or reintroduces an inversion, so the final order is exactly the
// converged order: on-time P0s first, then the late P1 ahead of the late P2.
console.log('  fixture 1: on-time P0s keep their locks, late P1 stays ahead of late P2');
{
  const sched = run([
    mk('planning-sav-like', '2026-08-28', 40, 2, 1),
    mk('Poser-like', '2026-11-02', 30, 1, 2),
    mk('ndf-like', '2026-12-10', 1, 0, 3),
    mk('recup-like', '2026-12-10', 0.25, 0, 4),
  ]);
  const titles = sched.map(t => t.title);
  assert.deepStrictEqual(titles, ['ndf-like', 'recup-like', 'Poser-like', 'planning-sav-like'],
    'converged order is stable under minimal locking');
  const byTitle = Object.fromEntries(sched.map(t => [t.title, t]));
  assert.strictEqual(byTitle['ndf-like'].late, false, 'P0 1h is on time (locked to front)');
  assert.strictEqual(byTitle['recup-like'].late, false, 'P0 0.25h is on time (locked to front)');
  assert.strictEqual(byTitle['Poser-like'].late, true, 'P1 stays late (deadline 4 weeks past)');
  assert.strictEqual(byTitle['planning-sav-like'].late, true, 'P2 stays late');
  assert.strictEqual(hasPriorityInversionAmongLate(sched), false, 'no inversion in the final schedule');
  console.log('    PASS');
}

// --- (2) Proxy lock: chosen by (priority, deadline) for an inversion between other tasks,
// redundant once the real inversion member is locked. Released by the phase.
console.log('  fixture 2: redundant proxy lock is released back to its deadline position');
{
  const sched = run([
    mk('T proxy', '2026-11-20', 20, 1, 1), // min (priority, deadline) among late -> locked first, as a proxy
    mk('X lowpri', '2026-11-25', 20, 2, 2), // the earlier-starting low-priority half of the inversion
    mk('W real', '2026-11-28', 20, 1, 3),   // the later-starting high-priority half -> locked second
    mk('U canary', '2026-12-15', 2, 2, 4),  // on time throughout; must stay on time
  ]);
  const titles = sched.map(t => t.title);
  // Before pruning the order is [T proxy, W real, X lowpri, U canary]; T's lock is
  // redundant (releasing it keeps U on time and creates no inversion), so T falls back to
  // its deadline position right after W.
  assert.deepStrictEqual(titles, ['W real', 'T proxy', 'X lowpri', 'U canary'],
    'proxy lock released; the real inversion member keeps the front');
  const byTitle = Object.fromEntries(sched.map(t => [t.title, t]));
  assert.strictEqual(byTitle['U canary'].late, false, 'on-time canary stays on time after the release');
  assert.strictEqual(byTitle['W real'].late, true, 'W keeps its (past-due) late status');
  assert.strictEqual(hasPriorityInversionAmongLate(sched), false, 'no inversion after the release');
  console.log('    PASS');
}

// --- (3) Dependency safety: the closure lock of a kept lock is never released.
console.log('  fixture 3: dependency-closure lock is protected, dependent stays on time');
{
  const sched = run([
    mk('dep D', '2026-11-20', 5, 2, 1, [], 'depd'),
    mk('X big', '2026-11-25', 70, 2, 2),
    mk('T needs D', '2026-12-10', 30, 0, 3, ['depd']),
  ]);
  const idx = Object.fromEntries(sched.map((t, i) => [t.title, i]));
  const byTitle = Object.fromEntries(sched.map(t => [t.title, t]));
  assert.ok(idx['dep D'] < idx['T needs D'],
    'the dependency keeps its front place (a kept lock depends on it)');
  assert.strictEqual(byTitle['T needs D'].late, false, 'dependent stays on time');
  assert.strictEqual(byTitle['dep D'].late, true, 'dep itself is past due and late');
  assert.strictEqual(byTitle['X big'].late, true, 'the big backlog task is late');
  assert.strictEqual(hasPriorityInversionAmongLate(sched), false, 'no inversion in the final schedule');
  console.log('    PASS');
}

console.log('\nAll minimal-locking tests passed!');
process.exit(0);
