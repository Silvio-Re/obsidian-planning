// src/scheduler.js - Scheduling logic (no Obsidian/Dataview dependencies)
// All emoji are imported from constants.js - NEVER use literal emoji

/**
 * Create an allocator for scheduling tasks across work days
 * Pure function - takes configuration and returns allocation functions
 */
export function createAllocator(today, workDays, meetIv, SCHEDULE) {
  const freeCache = {};

  function dayFree(di) {
    if (freeCache[di]) return freeCache[di];
    const ms = (meetIv[di] || []).slice().sort((a, b) => a.s - b.s);
    const free = [];
    let c = 0;
    for (const mi of ms) {
      if (mi.s > c) free.push([c, mi.s]);
      c = Math.max(c, mi.e);
    }
    if (c < 1) free.push([c, 1]);
    return (freeCache[di] = free.filter(iv => iv[1] - iv[0] > 1e-9));
  }

  let di = 0;
  let ivs = dayFree(0);
  let fi = 0;
  let pos = ivs[0] ? ivs[0][0] : 1;

  function advance() {
    while (di < workDays.length) {
      while (fi < ivs.length) {
        if (pos < ivs[fi][1] - 1e-9) return true;
        fi++;
        if (fi < ivs.length) pos = ivs[fi][0];
      }
      di++;
      if (di < workDays.length) {
        ivs = dayFree(di);
        fi = 0;
        pos = ivs[0] ? ivs[0][0] : 1;
      }
    }
    return false;
  }

  return {
    allocate: (hours) => {
      const segs = [];
      let rem = hours;
      while (rem > 1e-9 && advance()) {
        const iv = ivs[fi];
        // Integer calendar-day index. Luxon's midnight-to-midnight diff across a DST
        // boundary returns n \u00b1 1/24 per transition, so Math.round recovers the exact
        // calendar-day count; the raw float would shift segments ~1h and, after the
        // Math.floor in calToDT, land work on the wrong calendar day.
        const base = Math.round(workDays[di].diff(today, 'days').days);
        const availH = (iv[1] - pos) * SCHEDULE.hoursPerDay;
        const take = Math.min(availH, rem);
        const tf = take / SCHEDULE.hoursPerDay;
        segs.push({ calS: base + pos, calE: base + pos + tf });
        pos += tf;
        rem -= take;
      }
      return segs;
    },
    reset: () => {
      di = 0;
      ivs = dayFree(0);
      fi = 0;
      pos = ivs[0] ? ivs[0][0] : 1;
    }
  };
}

/**
 * Check if there's priority inversion among late tasks
 * Late tasks are those where endCal > dlIdx
 * Priority inversion: a higher priority task (lower number) comes after a lower priority task
 */
export function hasPriorityInversionAmongLate(sched) {
  const lateTasks = sched.filter(s => s.late);
  if (lateTasks.length < 2) return false;

  // Sort late tasks by their start time in the schedule
  const lateTasksByTime = [...lateTasks].sort((a, b) => a.startCal - b.startCal);

  // Check if any higher priority late task comes after a lower priority late task
  for (let i = 0; i < lateTasksByTime.length; i++) {
    for (let j = i + 1; j < lateTasksByTime.length; j++) {
      // If task j has higher priority (lower number) but comes later (higher startCal)
      if (lateTasksByTime[j].priority < lateTasksByTime[i].priority &&
          lateTasksByTime[j].startCal > lateTasksByTime[i].startCal) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Find the highest priority late task with the earliest deadline that is NOT already locked.
 * Among equal-priority late tasks the earliest deadline wins (a (priority, deadline) order,
 * consistent with the EDF heuristic), not the shortest duration.
 */
export function findHighestPriorityEarliestDeadlineLate(sched, lockedKeys) {
  const lateTasks = sched.filter(s => s.late && !lockedKeys.has(`${s.path}:${s.line}`));
  if (lateTasks.length === 0) return null;

  // Find the highest priority (lowest priority number) among late tasks
  const minPriority = Math.min(...lateTasks.map(t => t.priority));
  const highestPriorityLate = lateTasks.filter(t => t.priority === minPriority);

  // Among highest priority late tasks, pick the one with the earliest deadline
  let earliest = highestPriorityLate[0];
  for (const task of highestPriorityLate) {
    if (task.deadline < earliest.deadline) {
      earliest = task;
    }
  }

  return earliest;
}

/**
 * Schedule with EDF (Earliest Deadline First) respecting dependency order.
 * Uses topological sort with deadline constraint: among tasks whose
 * dependencies are all already placed, pick the earliest-deadline one
 * (tie-break: longer duration first).
 *
 * Pure function - takes items, lockedItems, allocator config
 *
 * Lateness rule (on purpose): a deadline counts from midnight of its date, and `late`
 * is `endCal > dlIdx`, so the deadline day itself is a buffer — a task is on time only
 * if it finishes by end of the previous working day. Work placed on the deadline's
 * date is late by definition. Do not "fix" this to `dlIdx + 1`; it is the intended
 * safety margin (documented in README > Deadline).
 */
export function scheduleWithEDF(remainingItems, lockedItems, allocator, today) {
  const lockedWithTimes = [];

  // First, allocate time for locked items (they've been placed first)
  for (const lockedItem of lockedItems) {
    // Integer day index — DST-exact (see the note in createAllocator).
    const dlIdx = Math.round(lockedItem.deadline.diff(today, 'days').days);
    const segs = lockedItem.duration <= 0 ? [{ calS: dlIdx, calE: dlIdx }] : allocator.allocate(lockedItem.duration);
    const startCal = segs.length ? segs[0].calS : dlIdx;
    const endCal = segs.length ? segs[segs.length - 1].calE : dlIdx;
    const late = endCal > dlIdx;

    lockedWithTimes.push({
      ...lockedItem,
      dlIdx,
      segs,
      startCal,
      endCal,
      late
    });
  }

  // Schedule remaining items respecting dependencies (topological EDF)
  // `scheduled` holds both "path:line" keys and task ids: deps reference ids (🆔),
  // while lock/correction entries are tracked by key. Ids are [\w-]+ so they can
  // never collide with a "path:line" key. A dep on an id that never appears
  // (typo, or a task with no own id) keeps the task unready and it falls through
  // to the cycle fallback below, preserving the orphan-dependency behavior.
  const scheduled = new Set();
  lockedItems.forEach(it => {
    scheduled.add(`${it.path}:${it.line}`);
    if (it.id != null) scheduled.add(it.id);
  });
  const unscheduled = new Map();
  remainingItems.forEach(item => unscheduled.set(`${item.path}:${item.line}`, item));
  const result = [];
  let cycleGuard = scheduled.size + unscheduled.size + 1;

  while (unscheduled.size > 0 && cycleGuard > 0) {
    cycleGuard--;

    // Find ready tasks: all deps already scheduled (or have no deps)
    const ready = [];
    for (const [key, item] of unscheduled) {
      if (item.deps.length === 0 || item.deps.every(dep => scheduled.has(dep))) {
        ready.push(item);
      }
    }

    // If no ready tasks but unscheduled remain, we have a cycle.
    // Fall back to remaining items sorted by deadline (handles orphan deps).
    if (ready.length === 0) {
      for (const item of remainingItems) {
        if (!scheduled.has(`${item.path}:${item.line}`)) {
          const dlIdx = Math.round(item.deadline.diff(today, 'days').days);
          const segs = item.duration <= 0 ? [{ calS: dlIdx, calE: dlIdx }] : allocator.allocate(item.duration);
          const startCal = segs.length ? segs[0].calS : dlIdx;
          const endCal = segs.length ? segs[segs.length - 1].calE : dlIdx;
          const late = endCal > dlIdx;
          scheduled.add(`${item.path}:${item.line}`);
          if (item.id != null) scheduled.add(item.id);
          result.push({ ...item, dlIdx, segs, startCal, endCal, late });
        }
      }
      break;
    }

    // Among ready tasks, pick earliest deadline; tie-break: longer duration
    ready.sort((a, b) => a.deadline - b.deadline || b.duration - a.duration);
    const chosen = ready[0];
    unscheduled.delete(`${chosen.path}:${chosen.line}`);
    scheduled.add(`${chosen.path}:${chosen.line}`);
    if (chosen.id != null) scheduled.add(chosen.id);

    const dlIdx = Math.round(chosen.deadline.diff(today, 'days').days);
    const segs = chosen.duration <= 0 ? [{ calS: dlIdx, calE: dlIdx }] : allocator.allocate(chosen.duration);
    const startCal = segs.length ? segs[0].calS : dlIdx;
    const endCal = segs.length ? segs[segs.length - 1].calE : dlIdx;
    const late = endCal > dlIdx;

    result.push({ ...chosen, dlIdx, segs, startCal, endCal, late });
  }

  return [...lockedWithTimes, ...result];
}

/**
 * Compute schedule using EDF with iterative priority correction for late tasks
 * Pure function - takes items, locks, today, SCHEDULE config
 * Returns schedule data with today, SCHEDULE, calToDT, idToAll, workDays
 */
export function computeSchedule(items, locks, today, SCHEDULE) {
  // Setup work days and meetings
  let sStart = today;
  while (sStart.weekday > 5) sStart = sStart.plus({ days: 1 });

  const totalWH = items.reduce((s, it) => s + it.duration, 0) + locks.reduce((s, l) => s + l.hours, 0);
  // Work-day horizon must cover BOTH the workload AND the farthest deadline: slack
  // (src/risk.js) only sees workDays, so a deadline beyond a workload-sized horizon
  // would silently truncate the capacity window and understate slack.
  const maxDLDay = Math.max(0, ...items.map(it => Math.round(it.deadline.diff(today, 'days').days)));
  const needWD = Math.max(
    Math.ceil(totalWH / (SCHEDULE.hoursPerDay / 2)) + 6,
    Math.ceil(maxDLDay) + 1
  );
  // Non-working days (holidays, vacation) carry zero capacity: the scheduler skips
  // them exactly like weekends, so work flows around them.
  const nonWorking = SCHEDULE.nonWorkingDays || new Set();
  const workDays = [];
  let d = sStart;
  let guard = 0;
  while (workDays.length < needWD && guard++ < 9000) {
    if (d.weekday <= 5 && !nonWorking.has(d.toFormat('yyyy-MM-dd'))) workDays.push(d);
    d = d.plus({ days: 1 });
  }
  if (workDays.length < needWD) {
    // Guard trip = ~24 years of consecutive non-working days, or a pathological
    // deadline: warn instead of silently returning a truncated horizon.
    console.warn('[planning] computeSchedule: work-day horizon truncated after 9000 calendar days; the schedule is incomplete (check USER_CONFIG.nonWorkingDays)');
  }

  const wdIndex = {};
  workDays.forEach((d, i) => wdIndex[d.toFormat('yyyy-MM-dd')] = i);

  const meetIv = {};
  const meetData = [];

  locks.forEach(lk => {
    const i = wdIndex[lk.day.toFormat('yyyy-MM-dd')];
    const sc = lk.hour + lk.min / 60;
    // (Unclamped) intra-day start/end fraction. A meeting past working hours keeps its
    // true position so the Gantt bar extends past the day's end into the next working
    // day (the user knows the meeting time and it must be enforced).
    const s = (sc - SCHEDULE.startHour) / SCHEDULE.hoursPerDay;
    const e = s + lk.hours / SCHEDULE.hoursPerDay;
    // Working-time lock: clamp to the day's [0,1] so only in-hours time is reserved;
    // a meeting that starts past the working day reserves no extra working time.
    const lockS = Math.max(0, Math.min(1, s));
    const lockE = Math.max(lockS, Math.min(1, e));
    const dayIdx = Math.round(lk.day.diff(today, 'days').days);
    lk.calS = dayIdx + s;
    lk.calE = dayIdx + e;
    if (i != null) (meetIv[i] = meetIv[i] || []).push({ s: lockS, e: lockE });
    meetData.push({ ...lk });
  });

  // Iterative scheduling with priority correction
  let remainingItems = [...items];
  let lockedItems = [];
  let lockedKeys = new Set();
  let finalSched = [];

  const maxIterations = items.length * 2;
  let iteration = 0;

  while (iteration < maxIterations) {
    iteration++;

    const allocator = createAllocator(today, workDays, meetIv, SCHEDULE);
    finalSched = scheduleWithEDF(remainingItems, lockedItems, allocator, today);

    // Check if there's priority inversion among late tasks
    if (!hasPriorityInversionAmongLate(finalSched)) {
      break;
    }

    // Find the highest priority late task with the earliest deadline that is NOT already locked
    const taskToLock = findHighestPriorityEarliestDeadlineLate(finalSched, lockedKeys);

    if (!taskToLock) {
      break;
    }

    // Lock this task — and, transitively, every one of its still-remaining dependencies,
    // in dependency order. Locking a task without its deps would place it FIRST in the
    // schedule (locked items are allocated before everything else), running it before
    // the very tasks it depends on. Pulling the dep closure in, ancestors first, keeps
    // the correction from violating the dependency order it is supposed to protect.
    const itemsByKey = new Map(remainingItems.map(item => [`${item.path}:${item.line}`, item]));
    const depClosure = [];
    const visited = new Set();
    const collectDeps = (item) => {
      const key = `${item.path}:${item.line}`;
      if (visited.has(key)) return;
      visited.add(key);
      // deps first (post-order): a task is pushed only after everything it needs.
      for (const depId of item.deps || []) {
        for (const cand of remainingItems) {
          if (cand.id === depId && !lockedKeys.has(`${cand.path}:${cand.line}`)) collectDeps(cand);
        }
      }
      depClosure.push(item);
    };
    collectDeps(taskToLock);

    for (const item of depClosure) {
      const taskKey = `${item.path}:${item.line}`;
      lockedKeys.add(taskKey);
      remainingItems = remainingItems.filter(rem =>
        `${rem.path}:${rem.line}` !== taskKey
      );
      lockedItems.push(item);
    }
  }

  if (iteration >= maxIterations && hasPriorityInversionAmongLate(finalSched)) {
    // Non-convergence means the inversion could not be resolved by locking (all
    // candidates already locked): warn instead of silently returning the last try.
    console.warn(`[planning] computeSchedule: priority correction did not converge in ${maxIterations} iterations; returning the schedule with an unresolved priority inversion`);
  }

  // Minimal locking: keep only the locks the converged schedule actually needs. Removing a
  // lock is safe only when, on the recomputed schedule, (a) no task that is currently on
  // time turns late (the lock was protecting its own task's or a neighbour's on-time
  // finish), and (b) no priority inversion reappears among the late tasks. Locks are tried
  // in reverse lock order (the latest corrections are the most likely to have been chosen
  // as a proxy for an inversion another lock already fixes); every accepted release becomes
  // the new baseline. A lock is never released while a kept lock depends on it
  // (transitively): the dependent is allocated first and would run before its own
  // dependency. Tasks locked through a dependency closure whose dependent is itself
  // released fall back into the pool together, where the normal dependency order applies.
  if (!hasPriorityInversionAmongLate(finalSched)) {
    const byId = new Map();
    const byKey = new Map();
    for (const it of items) {
      if (it.id != null) byId.set(it.id, it);
      byKey.set(`${it.path}:${it.line}`, it);
    }

    // Is `cand` reachable from the dependencies of any kept lock (other than itself)?
    const isKeptDependency = (cand) => {
      const candKey = `${cand.path}:${cand.line}`;
      for (const other of lockedItems) {
        if (other === cand) continue;
        const seen = new Set();
        const stack = [...(other.deps || [])];
        while (stack.length) {
          const d = stack.pop();
          if (seen.has(d)) continue;
          seen.add(d);
          if (d === candKey || d === cand.id) return true;
          const it = byId.get(d) || byKey.get(d);
          if (it) stack.push(...(it.deps || []));
        }
      }
      return false;
    };

    let prunedCount = 0;
    for (let i = lockedItems.length - 1; i >= 0; i--) {
      const cand = lockedItems[i];
      if (isKeptDependency(cand)) continue;
      const trialLocked = lockedItems.filter((l) => l !== cand);
      const trialPool = [...remainingItems, cand];
      const trialAllocator = createAllocator(today, workDays, meetIv, SCHEDULE);
      const trialSched = scheduleWithEDF(trialPool, trialLocked, trialAllocator, today);
      const onTimeNow = new Set(finalSched.filter(t => !t.late).map(t => `${t.path}:${t.line}`));
      const regressed = trialSched.some(t => onTimeNow.has(`${t.path}:${t.line}`) && t.late);
      if (regressed || hasPriorityInversionAmongLate(trialSched)) continue;
      lockedItems = trialLocked;
      remainingItems = trialPool;
      finalSched = trialSched;
      prunedCount++;
    }
    if (prunedCount > 0) {
      console.info(`[planning] computeSchedule: minimal locking released ${prunedCount} redundant lock(s)`);
    }
  }

  const sched = finalSched;

  // Build lookup maps
  const idToAll = {};
  sched.forEach(s => { if (s.id) idToAll[s.id] = s; });
  meetData.forEach(l => { if (l.id) idToAll[l.id] = l; });

  // A meeting (lock) is a fixed block and cannot itself be late. But tasks that
  // must be performed BEFORE the meeting are its prerequisites (lk.deps). If any
  // prerequisite task is late, the meeting is flagged as displayLate so the UI
  // can highlight it exactly like a late task (its prep work didn't finish on time).
  locks.forEach(lk => {
    let late = false;
    for (const dep of lk.deps || []) {
      const depTask = idToAll[dep];
      if (depTask && depTask.late) { late = true; break; }
    }
    lk.displayLate = late;
  });

  // Calendar utilities
  function calToDT(cal) {
    const dayOff = Math.floor(cal + 1e-9);
    const frac = cal - dayOff;
    return today.plus({
      days: dayOff,
      hours: SCHEDULE.startHour,
      minutes: Math.round(frac * SCHEDULE.hoursPerDay * 60)
    });
  }

  return { sched, meetData: locks, today, SCHEDULE, calToDT, idToAll, workDays, meetIv };
}
