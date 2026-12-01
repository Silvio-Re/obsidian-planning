// src/render/risk.js — at-risk panel: tasks with only a thin slack margin.
// Obsidian/Dataview dependent — tested via the bundled planning.md.
import { fmtDur } from '../constants.js';
import { openTask } from '../utils.js';

// Inline markdown supported by renderMd (**bold**, ~~del~~, `code`), rebuilt as DOM nodes so
// this panel never assigns innerHTML.
function appendRichText(parent, text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`)/);
  for (const part of parts) {
    if (!part) continue;
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) parent.createEl('strong', { text: part.slice(2, -2) });
    else if (part.length > 4 && part.startsWith('~~') && part.endsWith('~~')) parent.createEl('del', { text: part.slice(2, -2) });
    else if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) parent.createEl('code', { text: part.slice(1, -1) });
    else parent.createEl('span', { text: part });
  }
}

export function renderRisk(container, atRisk) {
  const div = container.createEl('div');
  div.style.cssText = 'font-size:13px;border:1px solid rgba(128,128,128,0.25);border-radius:6px;overflow:hidden;';
  if (!atRisk.length) {
    const empty = div.createEl('div', { text: 'No thin-margin tasks — every on-time task keeps at least a quarter day of slack before its deadline.' });
    empty.style.cssText = 'padding:8px;color:gray;font-size:12px;text-align:center;';
    return;
  }
  for (const t of atRisk) {
    const row = div.createEl('div');
    row.className = 'prow';
    row.setAttribute('data-path', t.path);
    row.setAttribute('data-line', String(t.line));
    row.style.cssText = 'cursor:pointer;display:flex;gap:8px;align-items:baseline;padding:4px 8px;border-bottom:1px solid rgba(128,128,128,0.15);';

    const slack = row.createEl('span', { text: fmtDur(Math.max(0, t.slackHours)) });
    slack.style.cssText = 'color:rgb(255,165,80);font-weight:bold;';

    const body = row.createEl('div');
    body.style.cssText = 'flex:1;overflow:hidden;';

    const title = body.createEl('div');
    appendRichText(title, t.title);
    title.createEl('b', { text: ` (${fmtDur(t.duration)})` });

    const meta = body.createEl('div', { text: `slack before due ${t.deadline.toFormat('dd LLL yyyy')} · ${t.file}` });
    meta.style.cssText = 'color:gray;font-size:11px;margin-top:2px;';

    openTask(row);
  }
}
