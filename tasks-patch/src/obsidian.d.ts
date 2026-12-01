// Ambient declaration so the TypeScript sources type-check in this sandbox,
// where the 'obsidian' package is not installed. At runtime inside Obsidian
// the real module is provided by the app; in tests it is resolved to
// scripts/obsidian-stub.js. main.js (hand-compiled, tested) is canonical.
declare module 'obsidian';
