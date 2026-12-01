// test/vs16.test.js — emoji variation selector (U+FE0F) tolerance.
//
// Obsidian's Tasks plugin and emoji pickers write the stopwatch as U+23F1 U+FE0F (⏱️), not the
// bare U+23F1 (⏱). The parser must read both identically: a 0.5h task was rendering as the 0.1h
// floor because the duration marker never matched.

import assert from 'assert';
import { DateTime } from 'luxon';
import {
  CLOCK, CALENDAR, ID_MARKER, BLOCK_MARKER, CHECK,
  ownDur, cleanTitle, dateRe, idRe, blkRe, completionRe,
} from '../src/constants.js';

const V = '\uFE0F';
const clock = CLOCK + V, cal = CALENDAR + V, id = ID_MARKER + V, blk = BLOCK_MARKER + V, check = CHECK + V;

// --- ownDur: the duration marker with and without the selector ---
assert.strictEqual(ownDur({ text: `Point ${clock} 0.5h` }), 0.5, 'VS16 stopwatch, decimal hours');
assert.strictEqual(ownDur({ text: `Point ${clock}0.5h` }), 0.5, 'VS16 stopwatch, no space');
assert.strictEqual(ownDur({ text: `Point ${clock} 30min` }), 0.5, 'VS16 stopwatch, minutes');
assert.strictEqual(ownDur({ text: `Point (${clock}:: 1h)` }), 1, 'VS16 stopwatch, legacy :: form');
assert.strictEqual(ownDur({ text: `Point ${CLOCK} 0.5h` }), 0.5, 'bare stopwatch still parses');
assert(Math.abs(ownDur({ text: `Point ${clock} 2d` }) - 15.6) < 1e-9, 'VS16 stopwatch, days use hoursPerDay');
console.log('  ownDur with VS16: PASS');

// --- cleanTitle: the selector must not truncate the title ---
assert.strictEqual(cleanTitle(`Point ${CALENDAR} 2026-11-13 9:30 ${clock} 0.5h`), 'Point', 'reported line');
assert.strictEqual(cleanTitle(`Write report ${clock} 2h`), 'Write report', 'duration stripped mid-title');
assert.strictEqual(cleanTitle(`\u{2764}${V} Review ${CALENDAR} 2026-11-13`), `\u{2764}${V} Review`, 'a VS16 emoji in the title survives');
console.log('  cleanTitle with VS16: PASS');

// --- the other markers accept the selector too ---
assert(dateRe.test(`${cal} 2026-11-13 9:30`), 'calendar + VS16');
assert(idRe.test(`${id} abc123`), 'id + VS16');
assert(blkRe.test(`${blk} dep1, dep2`), 'block + VS16');
assert(completionRe.test(`${check} 2026-11-13`), 'check + VS16');
console.log('  marker regexes with VS16: PASS');

// --- end to end: the reported line is a 0.5h lock, not the 0.1h floor ---
globalThis.dv = { date: (s) => { const d = DateTime.fromISO(String(s)); return d.isValid ? d : null; } };
const { collectPlannerData } = await import('../src/parser.js');
const task = {
  text: `Point ${CALENDAR} 2026-11-13 9:30 ${clock} 0.5h`,
  line: 1, status: ' ', completed: false, subtasks: [],
};
const data = collectPlannerData([{ file: { path: 'Projets/p.md', tasks: [task] } }]);
assert.strictEqual(data.locks.length, 1, 'a deadline with a time is a lock');
assert.strictEqual(data.locks[0].hours, 0.5, 'lock carries the parsed 0.5h');
assert.strictEqual(data.locks[0].title, 'Point', 'title carries no duration residue');
console.log('  collectPlannerData with VS16: PASS');

console.log('vs16: all assertions passed');
process.exit(0);
