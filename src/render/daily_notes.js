// src/render/daily_notes.js — "Completed today" view for a daily-note template.
// Shows the /Projets tasks completed on the day the block lives in, reusing the SAME grouped tree
// as the main dashboard's completed panel (renderCompleted, onlyDate mode) — one source of truth
// for both the monthly range view and the single-day view.

import { isCompleteDate, baseName, cleanTitle, ownDur, dateRe, fmtDur } from '../constants.js';
import { esc, escA, renderMd, openTask } from '../utils.js';
import { extractCompletedTask } from '../parser.js';
import { renderCompleted } from './completed.js';

// Open tasks marked [/] (in progress) from /Projets pages, ordered by file then line. Unlike the
// completed list this is not date-filtered: work in progress is shown whatever day it is.
export function collectInProgress(pages) {
  const out = [];
  for (const page of pages || []) {
    const path = page.file.path;
    for (const t of page.file.tasks) {
      if (t.status !== '/' || t.completed) continue;
      out.push({
        title: cleanTitle(t.text),
        path,
        file: baseName(path),
        line: t.line,
        hours: ownDur({ text: t.text }),
        due: (t.text.match(dateRe) || [])[1] || null,
      });
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

// In-progress tasks, one clickable row per task, same row shape as the ignored and parsing-error
// lists (class prow, data-path/data-line, openTask). Nothing is drawn when no task is in progress.
function renderInProgress(container, tasks) {
  if (!tasks.length) return;
  const box = container.createEl('div');
  box.style.cssText = 'font-size:13px;border:1px solid rgba(128,128,128,0.25);border-radius:6px;overflow:hidden;';
  box.innerHTML = tasks.map((t, idx) => `
    <div class="prow" data-path="${escA(t.path)}" data-line="${t.line}"
         style="cursor:pointer;display:flex;gap:8px;align-items:baseline;padding:4px 8px;border-bottom:1px solid rgba(128,128,128,0.15);">
      <span style="color:rgb(97,175,239);font-weight:bold;">${idx + 1}.</span>
      <div style="flex:1;">
        <div>${renderMd(t.title)} <b>(${fmtDur(t.hours)})</b></div>
        <div style="color:gray;font-size:11px;margin-top:2px;">${esc(t.file)}${t.due ? ` \u00b7 \ud83d\udcc5 ${esc(t.due)}` : ''}</div>
      </div>
    </div>`).join('');
  box.querySelectorAll('.prow').forEach(el => openTask(el));
}

// Collect finished ([x]) tasks from /Projets pages into the shared completion shape. Only tasks
// with a completion date ever reach renderCompleted (it filters on compDate), so tasks marked
// done without a completion marker are naturally excluded from the daily view.
export function collectDailyCompleted(pages) {
  const done = [];
  for (const page of pages || []) {
    const path = page.file.path;
    const file = baseName(path);
    for (const t of page.file.tasks) {
      if (!t.completed) continue;
      done.push(extractCompletedTask({ text: t.text, path, file, line: t.line }));
    }
  }
  return done;
}

// First candidate that is a real YYYY-MM-DD title, or null. Candidates are ordered by how
// directly they identify the day being viewed (own note > hosting note > active file), so the
// first hit is the most trustworthy one. Pure: trivially testable, no DOM/Obsidian calls.
export function pickDailyTitle(candidates) {
  for (const c of candidates || []) {
    if (isCompleteDate(c)) return c;
  }
  return null;
}

// Render the daily completed view. `dailyTitle` is the day to show (the hosting daily note's
// yyyy-mm-dd title) or null when no candidate resolves to a date (then show a hint instead of
// an empty tree). See the daily_notes.js entry for how candidates are collected.
export function renderDailyCompleted(container, pages, today, dailyTitle) {
  renderInProgress(container, collectInProgress(pages));
  // No header of its own: the embedding note already shows the title, so the block starts
  // directly with the tree (or the hint when the note is not a dated daily).
  if (!isCompleteDate(dailyTitle)) {
    container.createEl('div', {
      text: 'Place this block in one shared note and embed that note (![[shared note]]) in a dated daily note (file name YYYY-MM-DD), or paste it directly into one, to see the tasks completed that day.'
    }).style.cssText =
      'font-size:12px;color:gray;padding:6px 8px;border:1px solid rgba(128,128,128,0.2);border-radius:6px;margin-top:4px;';
    return;
  }
  const done = collectDailyCompleted(pages);
  renderCompleted(container, done, today, { onlyDate: dailyTitle });
}
