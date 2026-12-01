// test/duration_format.test.js — unit grammar (days, minutes) and display formatting.
//
// 1j = 1d = hoursPerDay (7.8h); 30 min = 0.5h. Weeks and months are not units.

import assert from 'assert';
import { CLOCK, ownDur, fmtDur, cleanTitle } from '../src/constants.js';

const dur = (v) => ownDur({ text: `T ${CLOCK} ${v}` });
const near = (a, b) => Math.abs(a - b) < 1e-9;

// --- grammar: every accepted spelling of the same value ---
assert(near(dur('30m'), 0.5), '30m');
assert(near(dur('30 min'), 0.5), '30 min');
assert(near(dur('30mn'), 0.5), '30mn');
assert(near(dur('30 minutes'), 0.5), '30 minutes');
assert(near(dur('1h30'), 1.5), '1h30');
assert(near(dur('1h30m'), 1.5), '1h30m');
assert(near(dur('1h30min'), 1.5), '1h30min');
assert(near(dur('1:30'), 1.5), '1:30');
assert(near(dur('1j'), 7.8), '1j');
assert(near(dur('1d'), 7.8), '1d');
assert(near(dur('1 jour'), 7.8), '1 jour');
assert(near(dur('1 journée'), 7.8), '1 journée');
assert(near(dur('2 days'), 15.6), '2 days');
assert(near(dur('2 heures'), 2), '2 heures');
assert(near(dur('2,5j'), 19.5), '2,5j');
assert(near(dur('1m'), 1 / 60), 'bare m is minutes');
assert.strictEqual(dur('1 semaine'), 0, 'weeks are not a unit');
assert.strictEqual(dur('1 mois'), 0, 'months are not a unit');
console.log('  duration grammar: PASS');

// --- display: minutes below an hour, hours up to a day, days above ---
assert.strictEqual(fmtDur(0), '0h');
assert.strictEqual(fmtDur(0.1), '6 min');
assert.strictEqual(fmtDur(0.25), '15 min');
assert.strictEqual(fmtDur(0.5), '30 min');
assert.strictEqual(fmtDur(0.75), '45 min');
assert.strictEqual(fmtDur(1), '1h');
assert.strictEqual(fmtDur(1.5), '1.5h');
assert.strictEqual(fmtDur(7.8), '1j');
assert.strictEqual(fmtDur(11.7), '1.5j \u00b7 11.7h');
assert.strictEqual(fmtDur(15.6), '2j \u00b7 15.6h');
assert.strictEqual(fmtDur(23.4), '3j \u00b7 23.4h');
assert.strictEqual(fmtDur(9), '1.15j \u00b7 9h');
console.log('  fmtDur: PASS');

// --- the duration is stripped from titles in every form ---
assert.strictEqual(cleanTitle(`Write report ${CLOCK} 1j`), 'Write report');
assert.strictEqual(cleanTitle(`Point ${CLOCK} 30m`), 'Point');
assert.strictEqual(cleanTitle(`Point ${CLOCK} 1h30min`), 'Point');
assert.strictEqual(cleanTitle(`Point ${CLOCK} 1 journée`), 'Point');
console.log('  cleanTitle: PASS');

console.log('duration_format: all assertions passed');
process.exit(0);
