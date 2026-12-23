// Lays workouts out across the week so every muscle group gets as much rest
// as possible before it is trained again, and decides what today's workout is.

import { SYNERGY } from './library.js';

// How hard a workout hits each muscle, 0..1. Six sets counts as a full dose.
export function muscleLoad(workout) {
  const raw = {};
  for (const ex of workout.exercises) {
    if (!ex.name?.trim()) continue;
    const sets = Math.max(1, Number(ex.sets) || 1);
    for (const m of ex.muscles || []) {
      raw[m] = (raw[m] || 0) + sets;
      for (const [helper, share] of Object.entries(SYNERGY[m] || {})) {
        raw[helper] = (raw[helper] || 0) + sets * share;
      }
    }
  }
  const load = {};
  for (const [m, v] of Object.entries(raw)) load[m] = Math.min(1, v / 6);
  return load;
}

// Days from a to the next b, going forwards round the week (1..7).
export const gap = (a, b) => (b - a + 7) % 7 || 7;

// Short gaps hurt far more than long ones help.
const penalty = (g) => 1 / (g * g);

// Lower is better. `loads` is a 7-slot array (Mon..Sun) of muscle loads or null.
export function scoreLayout(loads) {
  const days = [];
  for (let d = 0; d < 7; d++) if (loads[d]) days.push(d);
  if (!days.length) return 0;

  let cost = 0;

  // Whole-body recovery: spread the sessions themselves out a little.
  for (let i = 0; i < days.length; i++) {
    cost += 0.2 * penalty(gap(days[i], days[(i + 1) % days.length]));
  }

  // Per-muscle recovery: the main event.
  const muscles = new Set(days.flatMap((d) => Object.keys(loads[d])));
  for (const m of muscles) {
    const hit = days.filter((d) => loads[d][m] > 0);
    for (let i = 0; i < hit.length; i++) {
      const a = hit[i];
      const b = hit[(i + 1) % hit.length];
      cost += loads[a][m] * loads[b][m] * penalty(gap(a, b));
    }
  }
  return cost;
}

// items: workouts for one week (repeat a workout to train it twice).
// available: 7 booleans, Monday first. Returns null if they cannot fit.
export function arrange(items, available = Array(7).fill(true)) {
  const slots = [];
  for (let d = 0; d < 7; d++) if (available[d]) slots.push(d);
  if (!items.length || items.length > slots.length) return null;

  const loads = items.map(muscleLoad);
  const layout = Array(7).fill(null);
  let best = null;
  let bestCost = Infinity;

  // At most 7! = 5040 layouts, so just try them all.
  const place = (k) => {
    if (k === items.length) {
      // Between equally good layouts, prefer the one earlier in the week
      // (Mon/Wed/Fri rather than Mon/Thu/Sat).
      const tieBreak = layout.reduce((sum, i, d) => sum + (i == null ? 0 : d), 0) * 1e-5;
      const cost = scoreLayout(layout.map((i) => (i == null ? null : loads[i]))) + tieBreak;
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        best = layout.slice();
      }
      return;
    }
    for (const d of slots) {
      if (layout[d] != null) continue;
      layout[d] = k;
      place(k + 1);
      layout[d] = null;
    }
  };
  place(0);

  const days = best.map((i) => (i == null ? null : items[i]));
  return { days, cost: bestCost, ...restInfo(days) };
}

// Plain-language facts about a layout, for the "why this order" line.
export function restInfo(days) {
  const used = [];
  for (let d = 0; d < 7; d++) if (days[d]) used.push(d);
  const loads = days.map((w) => (w ? muscleLoad(w) : null));

  let sessionGap = 7;
  for (let i = 0; i < used.length; i++) {
    if (used.length > 1) sessionGap = Math.min(sessionGap, gap(used[i], used[(i + 1) % used.length]));
  }

  // Only muscles a workout really targets count here, not the helpers.
  let muscleGap = null;
  const muscles = new Set(used.flatMap((d) => Object.keys(loads[d])));
  for (const m of muscles) {
    const hit = used.filter((d) => loads[d][m] >= 0.5);
    if (hit.length < 2) continue;
    for (let i = 0; i < hit.length; i++) {
      const g = gap(hit[i], hit[(i + 1) % hit.length]);
      muscleGap = muscleGap == null ? g : Math.min(muscleGap, g);
    }
  }

  return {
    sessions: used.length,
    sessionRest: used.length > 1 ? sessionGap - 1 : null, // full days off between sessions (worst case)
    muscleRest: muscleGap == null ? null : muscleGap - 1, // full days off before a muscle is hit again (worst case)
  };
}

export const todayIndex = (date = new Date()) => (date.getDay() + 6) % 7;

export const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

// What should the app offer when the user says "yes, it's gym time"?
//   planned -> today has a workout on the plan
//   done    -> today's workout is already finished
//   rest    -> nothing today; `workout` is the next one coming up
//   none    -> no plan at all, show the list
export function suggestToday({ week, workouts, history }, now = new Date()) {
  const byId = (id) => workouts.find((w) => w.id === id && w.exercises.some((e) => e.name.trim())) ?? null;
  const today = todayIndex(now);
  const planned = byId(week[today]);

  if (planned) {
    const done = history.some((h) => h.workoutId === planned.id && sameDay(h.startedAt, now));
    return { kind: done ? 'done' : 'planned', workout: planned, dayIndex: today };
  }
  for (let i = 1; i < 7; i++) {
    const d = (today + i) % 7;
    const next = byId(week[d]);
    if (next) return { kind: 'rest', workout: next, dayIndex: d };
  }
  return { kind: 'none', workout: null, dayIndex: today };
}
