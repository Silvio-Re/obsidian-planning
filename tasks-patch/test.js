'use strict';

/**
 * Offline test suite for Tasks Duration Suggest.
 * Run with: npm test  (or: node test.js)
 * No dependencies: 'obsidian' is resolved to scripts/obsidian-stub.js.
 */

const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'obsidian') return require('./scripts/obsidian-stub.js');
    return origLoad.call(this, request, parent, isMain);
};

const assert = require('assert');
const Ctor = require('./main.js').default;

const NEW_PRESETS = '0.0834h,0.25h,0.5h,1h,2h,4h,7.8h';

function makePlugin(settings) {
    const p = Object.create(Ctor.prototype);
    p.settings = Object.assign({ durationSymbol: '⏱️', presets: NEW_PRESETS }, settings);
    return p;
}
// editor mock: getLine returns the full line (as Obsidian's Editor does);
// the third argument of grabSuggestions is the full line (onTrigger) or the
// query (getSuggestions) — the plugin must use editor.getLine, not that arg.
const mockEditor = (line, ch = line.length) => ({
    getCursor: () => ({ line: 0, ch }),
    getLine: () => line,
});
const BASE = () => [
    { suggestionType: 'empty', displayText: '⏎', appendText: '\n' },
    { suggestionType: 'default', displayText: '⏳ scheduled', appendText: 'x' },
];
const run = (p, line, ch = line.length) => p.injectDurationSuggestions(BASE(), mockEditor(line, ch), line);
// simulate Tasks' replacement math in selectSuggestion:
// from = {ch: insertAt ?? cursor.ch}; to = insertSkip ? from.ch + insertSkip : undefined;
// replaceRange(appendText, from, to)
const applyEntry = (line, ch, e) => {
    const from = e.insertAt !== undefined ? e.insertAt : ch;
    const to = e.insertSkip ? from + e.insertSkip : undefined;
    return line.slice(0, from) + e.appendText + (to !== undefined ? line.slice(to) : '');
};

// ---------- symbol-triggered presets (the seamless path) ----------
let p = makePlugin();
let line = '- [ ] write report ⏱️';
let res = run(p, line);
assert.deepStrictEqual(res.map(r => r.displayText),
    ['⏱️ 0.0834h', '⏱️ 0.25h', '⏱️ 0.5h', '⏱️ 1h', '⏱️ 2h', '⏱️ 4h', '⏱️ 7.8h', '⏳ scheduled'],
    'symbol alone at EOL -> all presets, then Tasks base (⏎ entry removed)');
assert.strictEqual(res[0].suggestionType, 'match');
assert.strictEqual(res[0].insertAt, line.indexOf('⏱️'));
assert.strictEqual(res[0].insertSkip, '⏱️'.length);
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] write report ⏱️ 0.0834h ',
    'replacement math yields "⏱️ 0.0834h "');

// symbol without VS16 typed, setting with VS16 (and vice versa)
line = '- [ ] task ⏱';
res = run(makePlugin(), line);
assert.strictEqual(res[0].displayText, '⏱️ 0.0834h', 'VS16 missing tolerated');
assert.strictEqual(res[0].insertSkip, '⏱'.length);
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] task ⏱️ 0.0834h ');
line = '- [ ] task ⏱️';
res = run(makePlugin({ durationSymbol: '⏱' }), line);
assert.strictEqual(res[0].displayText, '⏱ 0.0834h', 'VS16 extra tolerated');
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] task ⏱ 0.0834h ');

// symbol + space: the typed space is replaced, result has exactly one space
line = '- [ ] task ⏱️ ';
res = run(p, line);
assert.strictEqual(res[0].insertAt, line.indexOf('⏱️'));
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] task ⏱️ 0.0834h ',
    'symbol+space replaced cleanly');

// symbol + partial value filters the presets
line = '- [ ] task ⏱️ 0';
res = run(p, line);
assert.deepStrictEqual(res.slice(0, 3).map(r => r.displayText), ['⏱️ 0.0834h', '⏱️ 0.25h', '⏱️ 0.5h']);
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] task ⏱️ 0.0834h ');
line = '- [ ] task ⏱️ 1';
res = run(p, line);
assert.deepStrictEqual(res.slice(0, 1).map(r => r.displayText), ['⏱️ 1h']);

// partial that matches nothing -> all presets (popup already open)
line = '- [ ] task ⏱️ 9';
res = run(p, line);
assert.strictEqual(res.length, 8, 'no prefix match -> all presets + base');

// trailing punctuation after the partial is kept, not eaten
line = '- [ ] task ⏱️ 0,';
res = run(p, line);
assert.strictEqual(res[0].appendText, '⏱️ 0.0834h', 'no trailing space before punctuation');
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] task ⏱️ 0.0834h,');

// ---------- "already present on the line" -> never propose ----------
// complete duration right after the symbol
assert.strictEqual(run(p, '- [ ] task ⏱️ 0.5h').length, 2, 'complete duration after symbol -> base untouched (incl. ⏎)');
assert.strictEqual(run(p, '- [ ] task ⏱️0.5h,').length, 2, 'no-space complete duration + punct -> base');
// duration elsewhere before the symbol
assert.strictEqual(run(p, '- [ ] task ⏱️ 1h and ⏱️').length, 2, 'duration earlier on line -> base');
// duration after the cursor (cursor right after the symbol)
line = '- [ ] task ⏱️ 1h';
assert.strictEqual(run(p, line, line.indexOf('1h')).length, 2, 'duration later on line -> base');
// bare word suppressed when the line already has a duration
assert.strictEqual(run(p, '- [ ] task ⏱️ 2h and 0.5h').length, 2, 'bare word + existing duration -> base');

// ---------- bare duration word -> conversion (kept) ----------
line = '- [ ] write report 0.5h';
res = run(p, line);
assert.deepStrictEqual(res.map(r => r.displayText), ['⏱️ 0.5h', '⏳ scheduled']);
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] write report ⏱️ 0.5h ');

res = run(p, '- [ ] call 3 clients');
assert.strictEqual(res.length, 3, 'bare number, no duration on line -> field entry offered');
assert.strictEqual(res[0].displayText, '⏎', '⏎ keeps the top row');
assert.strictEqual(res[1].displayText, '⏱️ duration', 'field entry right below ⏎');
assert.strictEqual(run(p, '- [ ] thing 30m')[0].displayText, '⏱️ 30m');
assert.strictEqual(run(p, '- [ ] thing 1,5h')[0].displayText, '⏱️ 1.5h');
assert.strictEqual(run(p, '- [ ] thing 1h30')[0].displayText, '⏱️ 1h30m');
assert.strictEqual(run(p, '- [ ] thing 2H')[0].displayText, '⏱️ 2h');

line = '- [ ] finish specs 0.5h, then review';
res = run(p, line, line.indexOf(','));
assert.strictEqual(res[0].displayText, '⏱️ 0.5h');
assert.strictEqual(res[0].insertSkip, '0.5h'.length);
assert.strictEqual(applyEntry(line, line.indexOf(','), res[0]), '- [ ] finish specs ⏱️ 0.5h, then review');

assert.strictEqual(run(p, '- [ ] thing 30m.')[0].displayText, '⏱️ 30m');
res = run(p, '- [ ] thing ,');
assert.strictEqual(res.length, 3, 'punct-only -> field entry offered');
assert.strictEqual(res[0].displayText, '⏎', '⏎ keeps the top row');
assert.strictEqual(res[1].displayText, '⏱️ duration', 'field entry right below ⏎');

// ---------- Ps-style "add field" entry (seamless with Tasks' own popup) ----------
// Screenshot case: task line, Tasks popup already open (base non-empty), no duration on the line.
line = '- [ ] edcved 📅 2026-11-05 🔺 ';
res = run(p, line);
assert.strictEqual(res.length, 3, 'Tasks entries kept, one row added');
assert.strictEqual(res[0].suggestionType, 'empty', 'Tasks ⏎ entry keeps the TOP row');
assert.deepStrictEqual(res.map(r => r.displayText), ['⏎', '⏱️ duration', '⏳ scheduled'],
    '⏎ first, our field entry second, Tasks order preserved below');
assert.strictEqual(res[1].appendText, '⏱️ ', 'the ⏱️ row is the one that inserts the symbol');
assert.strictEqual(res[1].insertAt, undefined, 'field entry has no insertAt -> inserted at cursor, like Ps');
assert.strictEqual(res[1].suggestionType, undefined, 'field entry has no suggestionType, like Ps entries');
assert.strictEqual(applyEntry(line, line.length, res[1]), '- [ ] edcved 📅 2026-11-05 🔺 ⏱️ ');
// ⏎ is hoisted whatever its index in base, and ours leads when Tasks sends none
res = p.injectDurationSuggestions(
    [{ suggestionType: 'default', displayText: '⏳ scheduled', appendText: 'x' },
     { suggestionType: 'empty', displayText: '⏎', appendText: '\n' }],
    mockEditor('- [ ] reorder '), '- [ ] reorder ');
assert.deepStrictEqual(res.map(r => r.displayText), ['⏎', '⏱️ duration', '⏳ scheduled'],
    '⏎ hoisted to the top from any index');
res = p.injectDurationSuggestions(
    [{ suggestionType: 'default', displayText: '⏳ scheduled', appendText: 'x' }],
    mockEditor('- [ ] no enter '), '- [ ] no enter ');
assert.deepStrictEqual(res.map(r => r.displayText), ['⏱️ duration', '⏳ scheduled'],
    'no ⏎ in base -> our field entry leads');
// two-step flow: picking the field entry leaves the cursor right after "⏱️ " -> presets appear
res = run(p, '- [ ] edcved 📅 2026-11-05 🔺 ⏱️ ');
assert.deepStrictEqual(res.map(r => r.displayText),
    ['⏱️ 0.0834h', '⏱️ 0.25h', '⏱️ 0.5h', '⏱️ 1h', '⏱️ 2h', '⏱️ 4h', '⏱️ 7.8h', '⏳ scheduled'],
    'after picking the field entry, presets show and ⏎ is gone');
// never open the popup ourselves: empty base stays empty
assert.strictEqual(p.injectDurationSuggestions([], mockEditor('- [ ] task '), '- [ ] task ').length, 0,
    'empty base -> no field entry (popup opening stays Tasks\' decision)');
// symbol already anywhere on the line -> no field entry
assert.strictEqual(run(p, '- [ ] task ⏱️ 1h more').length, 2, 'duration on line -> base only');
assert.strictEqual(run(p, '- [ ] task ⏱️ note', 8).length, 2, 'symbol on line, cursor elsewhere -> base only');
// bare word still wins over the field entry (conversion offered, not the raw field entry)
res = run(p, '- [ ] write report 0.5h');
assert.deepStrictEqual(res.map(r => r.displayText), ['⏱️ 0.5h', '⏳ scheduled'], 'word conversion, no field entry');

// ---------- editor.getLine wins over the line/query argument ----------
res = p.injectDurationSuggestions(BASE(), mockEditor('- [ ] t ⏱️', '- [ ] t ⏱️'.length), '⏱️');
assert.strictEqual(res[0].displayText, '⏱️ 0.0834h', 'getSuggestions-style call (query arg) still works via getLine');

// ---------- presets parsing ----------
const p2 = makePlugin({ presets: '30m, junk, 1h, , 2h' });
assert.deepStrictEqual(p2.filterPresets(''), ['30m', '1h', '2h']);
assert.deepStrictEqual(p2.filterPresets('1'), ['1h']);
assert.deepStrictEqual(p2.filterPresets('zzz'), ['30m', '1h', '2h'], 'fallback to all');

// ---------- attach / restore integration ----------
class FakeEditorSuggestor {
    constructor() { this.plugin = { manifest: { id: 'obsidian-tasks-plugin' } }; this.calls = 0; }
    grabSuggestions(_editor, _file, _line, _settings) { this.calls++; return BASE(); }
}
const instance = new FakeEditorSuggestor();
const protoMethod = FakeEditorSuggestor.prototype.grabSuggestions;

const pl = makePlugin();
pl.app = { workspace: { editorSuggest: { suggests: [{ someOther: true }, instance] } } };

assert.strictEqual(pl.attach(), true, 'attach ok');
assert.strictEqual(instance.__durationSuggestPatched, true);
assert.ok(Object.hasOwn(instance, 'grabSuggestions'), 'patch created own property');

const taskLine = '- [ ] task ⏱️';
const ed = mockEditor(taskLine);
const out = instance.grabSuggestions(ed, null, taskLine, {});
assert.strictEqual(instance.calls, 1, 'original invoked');
assert.strictEqual(out[0].displayText, '⏱️ 0.0834h', 'wrapped call injects presets after symbol');
assert.strictEqual(out[out.length - 1].displayText, '⏳ scheduled');
assert.ok(!out.some(r => r.suggestionType === 'empty'), '⏎ entry removed when we inject');

assert.strictEqual(pl.attach(), true, 'idempotent re-attach');
assert.strictEqual(instance.calls, 1, 'no double wrap');

pl.restoreOriginal();
assert.strictEqual(instance.__durationSuggestPatched, undefined);
assert.ok(!Object.hasOwn(instance, 'grabSuggestions'), 'own-property shadow removed');
assert.strictEqual(instance.grabSuggestions, protoMethod, 'prototype method restored');

assert.strictEqual(pl.attach(), true, 're-attach after restore works');
pl.restoreOriginal();

// shape mismatch: instance found but no grabSuggestions -> refuse, once-only notice
const bad = { plugin: { manifest: { id: 'obsidian-tasks-plugin' } } };
pl.app.workspace.editorSuggest.suggests = [bad];
pl.shapeMismatchNoticed = false;
assert.strictEqual(pl.attach(), false, 'refuses on shape mismatch');
assert.strictEqual(pl.shapeMismatchNoticed, true, 'notices once');

// fallback identification by constructor name
const byName = { constructor: { name: 'EditorSuggestor' }, grabSuggestions() { return []; } };
pl.app.workspace.editorSuggest.suggests = [byName];
pl.patchedInstance = null; pl.originalGrabSuggestions = null; pl.grabSuggestionsWasOwnProperty = false;
assert.strictEqual(pl.attach(), true, 'found via constructor name');
pl.restoreOriginal();

// ---------- export shape & discovery fallbacks (diagnostics build) ----------
const mod = require('./main.js');
assert.strictEqual(typeof mod, 'function', 'module.exports is the plugin class itself');
assert.strictEqual(mod.default, mod, 'default export points at the same class');
assert.strictEqual(mod.normalizeDuration('1,5h'), '1.5h', 'normalizeDuration named export');

// suggests array under a non-standard key is found by the fallback scan
const inst2 = { plugin: { manifest: { id: 'obsidian-tasks-plugin' } }, grabSuggestions() { return []; } };
const pl3 = makePlugin();
pl3.app = { workspace: { editorSuggest: { _registered: [{ onTrigger() {} }, inst2] } } };
assert.strictEqual(pl3.attach(), true, 'found via fallback array scan on unknown key');
assert.strictEqual(inst2.__durationSuggestPatched, true);
pl3.restoreOriginal();
assert.strictEqual(inst2.__durationSuggestPatched, undefined, 'restored after fallback attach');

// plugin id containing 'tasks' (e.g. a fork) is accepted
const inst3 = { plugin: { manifest: { id: 'tasks-fork' } }, grabSuggestions() { return []; } };
const pl4 = makePlugin();
pl4.app = { workspace: { editorSuggest: { suggests: [inst3] } } };
assert.strictEqual(pl4.attach(), true, 'found via tasks-substring id');
pl4.restoreOriginal();

// no editorSuggest at all -> attach() returns false without throwing
const pl5 = makePlugin();
pl5.app = { workspace: {} };
assert.strictEqual(pl5.attach(), false, 'no editorSuggest -> false, no throw');

// status reporting does not throw and reports the suggests count
const pl6 = makePlugin();
pl6.app = { workspace: { editorSuggest: { suggests: [] } } };
assert.ok(pl6.describeStatus().includes('suggests=0'), 'describeStatus reports suggests count');

// ---------- days and minutes: grammar shared with the planning dashboard ----------
assert.strictEqual(mod.normalizeDuration('30m'), '30m');
assert.strictEqual(mod.normalizeDuration('30min'), '30m', 'min normalizes to m');
assert.strictEqual(mod.normalizeDuration('30mn'), '30m', 'mn normalizes to m');
assert.strictEqual(mod.normalizeDuration('1h30'), '1h30m');
assert.strictEqual(mod.normalizeDuration('1h30m'), '1h30m');
assert.strictEqual(mod.normalizeDuration('1h30min'), '1h30m', 'trailing min after the minutes');
assert.strictEqual(mod.normalizeDuration('1j'), '1j');
assert.strictEqual(mod.normalizeDuration('1d'), '1j', 'd normalizes to j');
assert.strictEqual(mod.normalizeDuration('1 jour'), '1j');
assert.strictEqual(mod.normalizeDuration('1 journée'), '1j');
assert.strictEqual(mod.normalizeDuration('2,5j'), '2.5j');
assert.strictEqual(mod.normalizeDuration('2 days'), '2j');
assert.strictEqual(mod.normalizeDuration('1 semaine'), null, 'weeks are not a unit');
assert.strictEqual(mod.normalizeDuration('1 mois'), null, 'months are not a unit');

// new default presets: minutes and a day
const p7 = makePlugin({ presets: '5m,15m,30m,1h,2h,4h,1j' });
assert.deepStrictEqual(p7.filterPresets(''), ['5m', '15m', '30m', '1h', '2h', '4h', '1j']);
assert.deepStrictEqual(p7.filterPresets('1'), ['15m', '1h', '1j'], 'partial value filters across units');
line = '- [ ] write report ⏱️';
res = run(p7, line);
assert.ok(res.some(r => r.displayText === '⏱️ 1j'), 'day preset offered');
assert.strictEqual(applyEntry(line, line.length, res.find(r => r.displayText === '⏱️ 1j')), '- [ ] write report ⏱️ 1j ');

// a complete day or minute duration on the line suppresses suggestions
assert.strictEqual(run(p7, '- [ ] write report ⏱️ 1j').length, 2, 'complete day duration -> base untouched');
assert.strictEqual(run(p7, '- [ ] write report ⏱️ 30m').length, 2, 'complete minute duration -> base untouched');

// bare day typed without the symbol converts to "⏱️ 1j"
line = '- [ ] write report 1j';
res = run(p7, line);
assert.strictEqual(res[0].displayText, '⏱️ 1j');
assert.strictEqual(applyEntry(line, line.length, res[0]), '- [ ] write report ⏱️ 1j ');
assert.strictEqual(run(p7, '- [ ] thing 30mn')[0].displayText, '⏱️ 30m');
assert.strictEqual(run(p7, '- [ ] thing 1h30min')[0].displayText, '⏱️ 1h30m');

console.log('all tests passed');
