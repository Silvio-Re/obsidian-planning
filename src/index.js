// src/index.js - Main orchestrator for Obsidian DataviewJS
// This is the entry point that gets wrapped in ```dataviewjs ```
// It uses dv, dv.app, and other Obsidian APIs

// Import all modules
import { USER_CONFIG, folderQuery, nonWorkingSet } from './config.js';
import { fmtDur } from './constants.js';
import { collectPlannerData } from './parser.js';
import { computeSchedule } from './scheduler.js';
import { computeCapacity } from './capacity.js';
import { buildExecutionSequence } from './execution_sequence.js';
import { selectTodayAgenda } from './agenda.js';
import { renderAgenda } from './render/agenda.js';
import { renderCapacity } from './render/capacity_chart.js';
import { renderGantt } from './render/gantt.js';
import { renderExecutionList } from './render/execution_list.js';
import { computeSlack, computeAtRisk } from './risk.js';
import { renderRisk } from './render/risk.js';
import { renderIgnored } from './render/ignored.js';
import { renderParsingErrors } from './render/parsing_errors.js';
import { renderCompleted } from './render/completed.js';

// =============================================
// MAIN EXECUTION
// =============================================

const pages = dv.pages(folderQuery(USER_CONFIG.folders));

// Collect all planner data
const { tasks: all, items, locks, warnings: parsingWarnings, completed } = collectPlannerData(pages);

const today = dv.date('today');
const SCHEDULE_CONFIG = { startHour: USER_CONFIG.startHour, hoursPerDay: USER_CONFIG.hoursPerDay, nonWorkingDays: nonWorkingSet(USER_CONFIG.nonWorkingDays) };

// Section header followed by its own container, appended in call order.
const section = (text, color) => {
  const h = dv.container.createEl('div', { text });
  h.style.cssText = `margin-top:16px;font-weight:700;font-size:13px;${color ? `color:${color};` : ''}`;
  return dv.container.createEl('div');
};

// ===== DIAGNOSTICS (always rendered, at the top: what the planner could not use) =====
// Ignored first-class undone tasks, then parsing errors, so they are seen before the schedule.
const ignored = all.filter(r => !r.isIndented && !r.hasChildren && !r.locked && !r.eff);
// A panel is drawn only when it has rows: an empty diagnostic is not shown at all.
if (ignored.length) renderIgnored(section('Ignored first-class undone tasks (to review, correct or delete)', 'rgb(224,108,117)'), ignored);
if (parsingWarnings.length) renderParsingErrors(section('Parsing errors (tasks with malformed metadata)', 'rgb(255,165,0)'), parsingWarnings);

// Set inside the schedule branch; called last so the capacity chart ends the view.
let renderCapacityLast = null;

if (!items.length) {
  dv.paragraph('No tasks with a duration and an (own or inherited) deadline found.');
} else {
  // --- Duplicate ID Warning ---
  const idCounts = new Map();
  all.forEach(t => { if (t.id == null) return; idCounts.set(t.id, (idCounts.get(t.id) || 0) + 1); });
  const dupIds = [...idCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id).sort();
  if (dupIds.length) {
    const dupWarn = dv.container.createEl('div', { text: '' });
    dupWarn.style.cssText = 'margin-top:12px;font-weight:700;font-size:13px;color:rgb(224,108,117);';
    dupWarn.textContent = `\u26a0 Duplicate task id${dupIds.length > 1 ? 's' : ''}: ${dupIds.map(id => `${id} (${idCounts.get(id)}\u00d7)`).join(', ')}`;
  }

  // ===== LOGIC PHASE =====
  const scheduleData = computeSchedule(items, locks, today, SCHEDULE_CONFIG);
  const capacityData = computeCapacity(items, locks, today, SCHEDULE_CONFIG);

  // ===== DEFICIT SUMMARY (needs schedule results) =====
  const { sched } = scheduleData;
  const deficitSummary = dv.container.createEl('div', { text: '' });
  deficitSummary.style.cssText = 'margin-top:12px;font-weight:700;font-size:13px;color:rgb(224,108,117);';
  const late = sched.filter(s => s.late).length;
  const planned = items.reduce((s, it) => s + it.duration, 0);
  const peakDeficit = capacityData.values.length ? -Math.min(0, ...capacityData.values) : 0;
  deficitSummary.textContent = `${late} late ${late === 1 ? 'task' : 'tasks'} \u2014 peak deficit ${fmtDur(peakDeficit)} \u2014 ${fmtDur(planned)} planned`;

  // ===== RENDERING PHASE =====
  // Today's agenda — the most actionable slice of the plan.
  const seq = buildExecutionSequence(sched, locks, today);
  const agendaRows = selectTodayAgenda(seq);
  renderAgenda(section('Today'), agendaRows, scheduleData.calToDT);
  // Gantt Chart
  renderGantt(section(`EDF schedule (single resource — weekday ${SCHEDULE_CONFIG.hoursPerDay}h — meetings fixed)`), scheduleData);
  // Execution List
  renderExecutionList(section('Planning — execution order'), seq, scheduleData.calToDT);
  // At-risk panel: on-time tasks whose slack margin is thin
  const slacked = computeSlack(scheduleData.sched, scheduleData.workDays, scheduleData.meetIv, SCHEDULE_CONFIG, today);
  renderRisk(section('At risk — on time but with almost no slack'), computeAtRisk(slacked, SCHEDULE_CONFIG));
  // Capacity chart: rendered after the completed tasks, at the very end.
  renderCapacityLast = () => renderCapacity(section('Capacity Chart'), capacityData, SCHEDULE_CONFIG);
}

// ===== COMPLETED TASKS (always rendered) =====
dv.container.createEl('div', { text: 'Completed tasks' }).style.cssText = 'margin-top:24px;font-weight:700;font-size:13px;';
renderCompleted(dv.container, completed, today);

// ===== CAPACITY CHART (last) =====
if (renderCapacityLast) renderCapacityLast();
