'use strict';

/**
 * Tasks Duration Suggest — main.js
 * Hand-compiled from src/main.ts (no bundling step needed: the only import is 'obsidian').
 * Adds duration (⏱) suggestions to the Obsidian Tasks auto-suggest popup.
 *
 * Seamless, Tasks-style behavior: typing the ⏱ symbol on a task line
 * immediately proposes the preset durations; if the line already contains a
 * duration (⏱ followed by a number) nothing is proposed. Replacement uses
 * the same insertAt/insertSkip math as Tasks' own entries.
 *
 * Diagnostics: logs to the dev console with the [tasks-duration-suggest] prefix
 * (Ctrl+Shift+I in Obsidian). Command "Log attach status to the console" prints a status line.
 */

const { Notice, Plugin, PluginSettingTab, Setting } = require('obsidian');

const TASKS_PLUGIN_ID = 'obsidian-tasks-plugin';
const ATTACH_INTERVAL_MS = 30000;
const LOG = '[tasks-duration-suggest]';

const DEFAULT_SETTINGS = {
    durationSymbol: '\u{23F1}\u{FE0F}',
    presets: '5m,15m,30m,1h,2h,4h,1j',
};

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalize a duration string to canonical "Nh", "Nm" (minutes) or "Nj" (days) form.
 * Returns null if the input is not a fully specified duration
 * (a bare number without unit is NOT a duration, so typing
 * "call 3 clients" never triggers suggestions).
 * Days are the largest unit (1j = 1d = the dashboard's hoursPerDay, 7.8h by default);
 * weeks and months are deliberately not units.
 */
function normalizeDuration(text) {
    if (!text) return null;
    const m = /^(\d+(?:[.,]\d+)?)\s*(h)(\d{1,2}(?:m|min)?)?$|^(\d+(?:[.,]\d+)?)\s*(m|mn|min)$|^(\d+(?:[.,]\d+)?)\s*(j|d|jours?|journées?|days?)$/i.exec(text);
    if (!m) return null;
    const num = (s) => s.replace(',', '.');
    if (m[1] !== undefined) {
        const minutes = m[3] ? m[3].replace(/(?:m|min)$/, '') : '';
        return `${num(m[1])}h${minutes ? minutes + 'm' : ''}`;
    }
    if (m[4] !== undefined) return `${num(m[4])}m`;
    return `${num(m[6])}j`;
}

class DurationSuggestPlugin extends Plugin {
    async onload() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
        this.patchedInstance = null;
        this.originalGrabSuggestions = null;
        this.grabSuggestionsWasOwnProperty = false;
        this.shapeMismatchNoticed = false;
        this.attachedNoticed = false;
        this.lastFailureLog = '';

        this.log('loaded; will look for the Tasks suggester');
        this.addSettingTab(new DurationSuggestSettingTab(this));

        this.addCommand({
            id: 'reattach',
            name: 'Re-attach to the Tasks auto-suggest',
            callback: () => {
                this.restoreOriginal();
                if (this.attach()) {
                    new Notice('Duration suggestions are attached to the Tasks popup.');
                } else {
                    new Notice(
                        'Could not find the Tasks auto-suggest. Is the Tasks plugin enabled? ' +
                            'Check the console for [tasks-duration-suggest] lines.'
                    );
                }
            },
        });

        this.addCommand({
            id: 'status',
            name: 'Log attach status to the console',
            callback: () => this.log('status:', this.describeStatus()),
        });

        // Attach as soon as the layout is ready, and keep trying quietly in
        // case the Tasks plugin gets enabled later. attach() is idempotent.
        this.app.workspace.onLayoutReady(() => this.attach());
        this.registerInterval(window.setInterval(() => this.attach(), ATTACH_INTERVAL_MS));
    }

    onunload() {
        this.restoreOriginal();
        this.log('unloaded');
    }

    log(...args) {
        console.log(LOG, ...args);
    }

    describeStatus() {
        const suggests = this.findSuggestsArray();
        const ids = (suggests || []).map((s) => {
            return (s && s.plugin && s.plugin.manifest && s.plugin.manifest.id) ||
                (s && s.constructor && s.constructor.name) || '?';
        });
        return (
            `patched=${this.patchedInstance ? 'yes' : 'no'}; ` +
            `suggests=${suggests ? suggests.length : 'NOT FOUND'} [${ids.join(', ')}]; ` +
            `editorSuggest keys: ${this.editorSuggestKeys()}`
        );
    }

    editorSuggestKeys() {
        const es = this.app.workspace && this.app.workspace.editorSuggest;
        if (!es) return `editorSuggest is ${typeof es}`;
        try {
            return Object.getOwnPropertyNames(es).join(',');
        } catch {
            return '?';
        }
    }

    /** Log an attach failure, but only when the failure reason changes (the retry loop runs forever). */
    logAttachFailure(msg) {
        if (msg !== this.lastFailureLog) {
            this.lastFailureLog = msg;
            this.log(msg);
        }
    }

    restoreOriginal() {
        const instance = this.patchedInstance;
        if (instance && this.originalGrabSuggestions) {
            if (this.grabSuggestionsWasOwnProperty) {
                instance.grabSuggestions = this.originalGrabSuggestions;
            } else {
                // grabSuggestions originally lived on the prototype:
                // remove the own-property shadow we created.
                delete instance.grabSuggestions;
            }
            delete instance.__durationSuggestPatched;
            this.log('detached from the Tasks suggester');
        }
        this.patchedInstance = null;
        this.originalGrabSuggestions = null;
    }

    /**
     * The registered editor suggesters normally live in
     * `app.workspace.editorSuggest.suggests` (internal, not in the public API).
     * If that property is missing/renamed in some Obsidian version, fall back to
     * scanning the manager object for any array of suggester-like objects.
     */
    findSuggestsArray() {
        const es = this.app.workspace && this.app.workspace.editorSuggest;
        if (!es) return null;
        if (Array.isArray(es.suggests)) return es.suggests;
        const seen = new Set();
        let obj = es;
        while (obj && obj !== Object.prototype) {
            for (const key of Object.getOwnPropertyNames(obj)) {
                if (seen.has(key)) continue;
                seen.add(key);
                let v;
                try {
                    v = obj[key];
                } catch {
                    continue;
                }
                if (
                    Array.isArray(v) &&
                    v.length > 0 &&
                    v.some(
                        (x) =>
                            x !== null &&
                            typeof x === 'object' &&
                            ('onTrigger' in x || 'getSuggestions' in x || 'grabSuggestions' in x)
                    )
                ) {
                    return v;
                }
            }
            obj = Object.getPrototypeOf(obj);
        }
        return null;
    }

    /** Find the Tasks EditorSuggestor among registered editor suggests. */
    findTasksSuggester() {
        const suggests = this.findSuggestsArray();
        if (!suggests) {
            this.logAttachFailure(
                `no suggests array found on app.workspace.editorSuggest; keys: ${this.editorSuggestKeys()}`
            );
            return null;
        }
        for (const suggest of suggests) {
            const id = suggest && suggest.plugin && suggest.plugin.manifest
                ? suggest.plugin.manifest.id
                : undefined;
            if (id === TASKS_PLUGIN_ID || (typeof id === 'string' && id.includes('tasks'))) {
                return suggest;
            }
            if (
                suggest &&
                suggest.constructor &&
                suggest.constructor.name === 'EditorSuggestor' &&
                typeof suggest.grabSuggestions === 'function'
            ) {
                return suggest;
            }
        }
        const ids = suggests
            .map((s) => {
                return (s && s.plugin && s.plugin.manifest && s.plugin.manifest.id) ||
                    (s && s.constructor && s.constructor.name) || '?';
            })
            .join(', ');
        this.logAttachFailure(`no Tasks suggester among ${suggests.length} suggests: [${ids}]`);
        return null;
    }

    /** Wrap the Tasks suggester's grabSuggestions so duration entries are injected. Idempotent. */
    attach() {
        const instance = this.findTasksSuggester();
        if (!instance) return false;

        if (instance.__durationSuggestPatched) return true; // already attached
        if (typeof instance.grabSuggestions !== 'function') {
            // Tasks changed its internals; refuse to guess, and say so only once.
            if (!this.shapeMismatchNoticed) {
                this.shapeMismatchNoticed = true;
                this.log('shape mismatch: Tasks suggester found but grabSuggestions is not a function');
                new Notice(
                    'Tasks Duration Suggest: the Tasks plugin was found, but its auto-suggest ' +
                        'no longer matches the expected shape. The plugin needs an update.'
                );
            }
            return false;
        }

        instance.__durationSuggestPatched = true;
        this.grabSuggestionsWasOwnProperty = Object.prototype.hasOwnProperty.call(
            instance,
            'grabSuggestions'
        );
        const original = instance.grabSuggestions.bind(instance);
        this.patchedInstance = instance;
        this.originalGrabSuggestions = instance.grabSuggestions;

        instance.grabSuggestions = (editor, file, line, settings) => {
            const base = original(editor, file, line, settings) || [];
            return this.injectDurationSuggestions(base, editor, line);
        };
        this.log(`attached to Tasks suggester (plugin id: ${(instance.plugin && instance.plugin.manifest && instance.plugin.manifest.id) || '?'})`);
        if (!this.attachedNoticed) {
            this.attachedNoticed = true;
            new Notice('Tasks Duration Suggest: attached to the Tasks auto-suggest popup.');
        }
        return true;
    }

    /**
     * Wrap Tasks' own suggestions with duration entries.
     *
     * The third argument of grabSuggestions is the full line when called from
     * onTrigger and the query (line before cursor) when called from
     * getSuggestions, so the line is read from the editor directly.
     */
    injectDurationSuggestions(base, editor, line) {
        const cursor = editor.getCursor();
        const fullLine =
            typeof editor.getLine === 'function'
                ? editor.getLine(cursor.line) ?? line ?? ''
                : line ?? '';
        const before = fullLine.slice(0, cursor.ch);
        const after = fullLine.slice(cursor.ch);

        const symbol = this.settings.durationSymbol || '\u{23F1}\u{FE0F}';
        const durationOnLine = this.durationOnLineRegex();
        const symbolAnywhere = new RegExp(this.symbolCore() + '\\uFE0F?');
        const symMatch = this.symbolEndRegex().exec(before);

        let entries = [];
        let fieldEntry = false;
        if (symMatch) {
            // Seamless rule (same as Tasks' own emoji fields): if the line
            // already contains a duration anywhere except the partial value
            // currently being typed, propose nothing.
            const rest = before.slice(0, symMatch.index) + symMatch[1] + symMatch[2] + after;
            if (!durationOnLine.test(rest)) {
                const partial = symMatch[3];
                // Split off trailing punctuation ("⏱ 0.5h," at the end of a
                // sentence) so it is kept in the line when replacing.
                const punctMatch = /[.,;:!?]+$/.exec(partial);
                const punct = punctMatch ? punctMatch[0] : '';
                const core = punct ? partial.slice(0, partial.length - punct.length) : partial;
                // A complete duration is already typed here: no suggestions.
                if (!normalizeDuration(core)) {
                    const values = this.filterPresets(core);
                    const insertAt = symMatch.index;
                    const insertSkip = symMatch[0].length - punct.length;
                    const trailing = punct ? '' : ' ';
                    entries = values.map((v) => ({
                        suggestionType: 'match',
                        displayText: `${symbol} ${v}`,
                        appendText: `${symbol} ${v}${trailing}`,
                        insertAt,
                        insertSkip,
                        taskItDependsOn: null,
                    }));
                }
            }
        } else if (!symbolAnywhere.test(fullLine)) {
            // No duration symbol anywhere on the line yet.
            // Bare duration typed without the symbol, e.g. "0.5h" -> offer "⏱️ 0.5h".
            const wordMatch = /\S+$/.exec(before);
            if (wordMatch) {
                entries = this.buildWordSuggestions(wordMatch[0], wordMatch.index, symbol, after);
            }
            if (entries.length === 0 && base.length > 0) {
                // Ps-style "add field" entry, exactly like Tasks' own emoji field
                // entries ("🛫 start date", "📅 due date", ...): appended at the
                // cursor (no insertAt/insertSkip), shown only when the Tasks popup
                // is already open. Picking it inserts "⏱️ ", which then triggers
                // the preset list via the symbol path above.
                entries = [
                    {
                        displayText: `${symbol} duration`,
                        appendText: `${symbol} `,
                        taskItDependsOn: null,
                    },
                ];
                fieldEntry = true;
            }
        }

        if (entries.length === 0) return base;

        this.log(
            `injecting ${entries.length} duration ${entries.length === 1 ? 'entry' : 'entries'} ` +
                `(first: ${entries[0].displayText})`
        );

        if (fieldEntry) {
            // ⏎ keeps the top row: Enter on an untouched popup must still insert
            // a newline. Our ⏱️ row comes right below it, then the rest of Tasks'
            // entries in their original order (its emoji field entries stay
            // available, nothing is dropped). ⏎ is hoisted whatever its index in
            // base; if Tasks stops sending it, ours goes on top.
            const enterIdx = base.findIndex((s) => s.suggestionType === 'empty');
            if (enterIdx === -1) return [...entries, ...base];
            return [base[enterIdx], ...entries, ...base.filter((_, i) => i !== enterIdx)];
        }

        // Our entries are real matches for what the user typed, so the ⏎
        // ("just newline") entry is not wanted: Enter should insert the duration.
        // (Same rule Tasks applies internally: it only adds ⏎ when no 'match'
        // entry exists.)
        const withoutEnter = base.filter((s) => s.suggestionType !== 'empty');
        return [...entries, ...withoutEnter];
    }

    /** Bare duration word (e.g. "0.5h", "30m", with optional trailing punctuation) -> "⏱️ 0.5h". */
    buildWordSuggestions(word, wordStart, symbol, after = '') {
        const punctMatch = /[.,;:!?]+$/.exec(word);
        const punct = punctMatch ? punctMatch[0] : '';
        const core = punct ? word.slice(0, word.length - punct.length) : word;
        if (core === '') return [];
        const normalized = normalizeDuration(core);
        if (!normalized) return [];
        // No trailing space when punctuation either was typed or follows the cursor.
        const noTrailingSpace = punct !== '' || /^[.,;:!?]$/.test(after.charAt(0));
        return [
            {
                suggestionType: 'match',
                displayText: `${symbol} ${normalized}`,
                appendText: `${symbol} ${normalized}${noTrailingSpace ? '' : ' '}`,
                insertAt: wordStart,
                insertSkip: core.length,
                taskItDependsOn: null,
            },
        ];
    }

    /** The configured symbol with variation selectors stripped, regex-escaped. */
    symbolCore() {
        const symbol = this.settings.durationSymbol || '\u{23F1}\u{FE0F}';
        // Strip the variation selectors from the symbol itself, then allow one
        // optional U+FE0F, so "⏱" and "⏱️" match regardless of which variant
        // the settings contain or the user typed.
        return [...symbol]
            .filter((c) => c !== '\uFE0F')
            .map(escapeRegExp)
            .join('');
    }

    /** Matches "symbol + optional spaces + partial value" at the end of the text before the cursor. */
    symbolEndRegex() {
        return new RegExp('(' + this.symbolCore() + '\\uFE0F?)([ \\t]*)(\\S*)$');
    }

    /** Matches a duration already present on a line: the symbol followed by a number. */
    durationOnLineRegex() {
        return new RegExp(this.symbolCore() + '\\uFE0F?\\s*\\d');
    }

    /** Preset values, filtered by the partial value already typed (all presets if nothing matches). */
    filterPresets(core) {
        const presets = this.parsePresets();
        if (core === '') return presets;
        const filtered = presets.filter((p) => p.startsWith(core));
        return filtered.length > 0 ? filtered : presets;
    }

    parsePresets() {
        return this.settings.presets
            .split(',')
            .map((p) => normalizeDuration(p.trim()))
            .filter((p) => p !== null);
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }
}

class DurationSuggestSettingTab extends PluginSettingTab {
    constructor(plugin) {
        super(plugin.app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();

        new Setting(containerEl)
            .setName('Duration symbol')
            .setDesc('The symbol inserted before the duration, e.g. ⏱️')
            .addText((text) =>
                text
                    .setPlaceholder('\u{23F1}\u{FE0F}')
                    .setValue(this.plugin.settings.durationSymbol)
                    .onChange(async (value) => {
                        this.plugin.settings.durationSymbol = value || '\u{23F1}\u{FE0F}';
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('Preset durations')
            .setDesc('Comma-separated typical values offered right after the duration symbol on a task line.')
            .addText((text) =>
                text
                    .setPlaceholder('5m,15m,30m,1h,2h,4h,1j')
                    .setValue(this.plugin.settings.presets)
                    .onChange(async (value) => {
                        this.plugin.settings.presets = value || '5m,15m,30m,1h,2h,4h,1j';
                        await this.plugin.saveSettings();
                    })
            );

        containerEl.createEl('p', {
            text: 'Usage: on a task line, type the duration symbol ⏱️ (optionally followed by a partial value such as "0") to get the preset durations in the Tasks popup — Enter inserts one, producing e.g. "⏱️ 30m". If the line already contains a duration, nothing is proposed. Typing a bare duration such as "30m" or "1j" converts it to "⏱️ 30m" / "⏱️ 1j". Requires the Tasks plugin (tested with Tasks 8.x). If suggestions do not appear, open the console (Ctrl+Shift+I) and look for [tasks-duration-suggest] lines, then run the command "Log attach status to the console".',
        });
    }
}

// Dual export: Obsidian unwraps `module.exports.default`, but some loaders use
// the module itself as the plugin class — support both.
module.exports = DurationSuggestPlugin;
module.exports.default = DurationSuggestPlugin;
module.exports.normalizeDuration = normalizeDuration;
