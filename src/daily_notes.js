// src/daily_notes.js — entry point for the daily-note template (bundled into daily.md).
// Mirrors index.js: shows the /Projets tasks completed on the day of the daily note it lives in.
// It uses dv, dv.app, and other Obsidian APIs, same as index.js.

import { renderDailyCompleted, pickDailyTitle } from './render/daily_notes.js';
import { USER_CONFIG, folderQuery } from './config.js';

const pages = dv.pages(folderQuery(USER_CONFIG.folders));

const today = dv.date('today');

// Which day should this view show? Two placements are supported, so the bundle does NOT have to
// be copied into every daily note (that would bloat the vault with 40 KB per note and make every
// version bump a mass re-paste):
//
//   1. pasted directly into a dated daily note (YYYY-MM-DD) — dv.current() gives the day;
//   2. pasted ONCE into a shared note, embedded in each daily note as ![[shared note]] — then
//      dv.current() is the SHARED note (embeds resolve to the embedded file), and the day is
//      recovered from the HOST note: the workspace leaf whose view contains this block, with
//      the active file as a best-effort fallback when the container is not yet in the DOM.
//
// Candidates are checked in that order of trust; pickDailyTitle keeps the first real date.
const current = (dv.current && dv.current()) || null;
const ownTitle = current && current.file ? current.file.name : null;

// Host note: scan the workspace for the leaf whose rendered view contains this block's
// container. Pane-scoped (correct even with several notes open), works in reading view and
// live preview. Best-effort: any failure just falls through to the next candidate.
let hostTitle = null;
try {
  const ws = dv.app && dv.app.workspace;
  if (ws && typeof ws.iterateAllLeaves === 'function') {
    ws.iterateAllLeaves((leaf) => {
      const v = leaf && leaf.view;
      if (v && v.file && v.file.basename && v.containerEl && v.containerEl.contains &&
          v.containerEl.contains(dv.container)) {
        hostTitle = v.file.basename;
      }
    });
  }
} catch (_) {}

// Active-file fallback: the note the user is currently looking at (covers containers that are
// not attached to a leaf's DOM yet when the block executes). Also best-effort.
let activeTitle = null;
try {
  const ws = dv.app && dv.app.workspace;
  const f = ws && typeof ws.getActiveFile === 'function' ? ws.getActiveFile() : null;
  if (f && f.basename) activeTitle = f.basename;
} catch (_) {}

const dailyTitle = pickDailyTitle([ownTitle, hostTitle, activeTitle]);

renderDailyCompleted(dv.container, pages, today, dailyTitle);
