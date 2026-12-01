'use strict';

/**
 * Minimal stub of the 'obsidian' module, enough for the offline unit tests.
 * Loaded automatically by test.js via a require() hook — no npm install needed.
 */

class Plugin {
    constructor(app, manifest) {
        this.app = app;
        this.manifest = manifest;
    }
}

class PluginSettingTab {
    constructor(app, plugin) {
        this.app = app;
        this.plugin = plugin;
    }
}

class Setting {
    constructor(el) {
        this.el = el;
    }
    setName() { return this; }
    setDesc() { return this; }
    addText(cb) {
        const t = {
            setPlaceholder() { return t; },
            setValue() { return t; },
            onChange() { return t; },
        };
        cb(t);
        return this;
    }
}

class Notice {}

module.exports = { Plugin, PluginSettingTab, Setting, Notice };
