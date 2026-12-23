// Are you getting stronger? Everything here is worked out from the history
// already on the phone.

// One spelling per exercise ("Bench Presses" = "bench press"). Must match
// exercise_key() in backend/schema.sql, which does the same on the server.
export const exerciseKey = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/(ss|x|ch|sh)es\b/g, '$1')
    .replace(/s\b/g, '');

const isLift = (set) => !set.timed && set.weight > 0 && set.reps >= 1;

// Per exercise, the heaviest set of each workout it appeared in, oldest
// first. Most recently trained exercise comes first in the list.
//   [{ key, name, points: [{ at, weight, reps }], best, first, last, change }]
export function exerciseProgress(history) {
  const byKey = new Map();
  for (const entry of [...history].sort((a, b) => a.startedAt - b.startedAt)) {
    const tops = new Map(); // this workout's heaviest set per exercise
    for (const set of entry.sets) {
      if (!isLift(set)) continue;
      const key = exerciseKey(set.name);
      const top = tops.get(key);
      if (!top || set.weight > top.weight || (set.weight === top.weight && set.reps > top.reps)) {
        tops.set(key, { name: set.name, weight: set.weight, reps: set.reps });
      }
    }
    for (const [key, top] of tops) {
      const item = byKey.get(key) ?? { key, name: top.name, points: [] };
      item.name = top.name; // the latest spelling wins
      item.points.push({ at: entry.startedAt, weight: top.weight, reps: top.reps });
      byKey.set(key, item);
    }
  }
  return [...byKey.values()]
    .map((item) => {
      const first = item.points[0];
      const last = item.points[item.points.length - 1];
      const best = item.points.reduce((a, b) => (b.weight > a.weight ? b : a));
      return { ...item, first, last, best, change: last.weight - first.weight };
    })
    .sort((a, b) => b.last.at - a.last.at);
}

// Time to add weight? If the last time you did this exercise you finished
// every planned set, at the planned weight, for all the planned reps, the
// next step up is suggested. Otherwise null: stay where you are.
export function suggestWeight(exercise, history, unit) {
  const weight = Number(exercise.weight) || 0;
  if (exercise.timed || weight <= 0) return null;
  const key = exerciseKey(exercise.name);
  const lastTime = [...history].sort((a, b) => b.startedAt - a.startedAt).find((entry) => entry.sets.some((s) => exerciseKey(s.name) === key));
  if (!lastTime) return null;
  const sets = lastTime.sets.filter((s) => exerciseKey(s.name) === key);
  const allDone = sets.length >= (Number(exercise.sets) || 1) && sets.every((s) => s.weight >= weight && s.reps >= (Number(exercise.reps) || 1));
  if (!allDone) return null;
  const light = unit === 'lb' ? weight < 45 : weight < 20; // small dumbbells go up in smaller jumps
  const step = unit === 'lb' ? (light ? 2.5 : 5) : light ? 1 : 2.5;
  return Math.round((weight + step) * 100) / 100;
}

// --- loading the bar ---------------------------------------------------------

const BARBELL = /bench pres|squat|deadlift|overhead pres|military pres|barbell|hip thrust|romanian|\brdl\b|skull|good morning|t bar|shrug/;
const NOT_BARBELL = /dumbbell|goblet|bulgarian|machine|smith|cable|kettlebell|\bdb\b/;

// Which plates go on each side of the bar for this weight. Only for lifts
// done with a barbell, and only when the weight can be made exactly.
//   { bar, perSide: [25, 1.25] }   (perSide is empty for "just the bar")
export function plateBreakdown(name, weight, unit) {
  const key = exerciseKey(name);
  if (!BARBELL.test(key) || NOT_BARBELL.test(key)) return null;
  const bar = unit === 'lb' ? 45 : 20;
  const plates = unit === 'lb' ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  if (!(weight >= bar)) return null;
  let left = (weight - bar) / 2;
  const perSide = [];
  for (const plate of plates) {
    while (left >= plate - 1e-9) {
      perSide.push(plate);
      left -= plate;
    }
  }
  return left > 1e-6 ? null : { bar, perSide };
}

// --- showing up ---------------------------------------------------------------

const DAY = 86_400_000;
const mondayOf = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
};
// Counted from the calendar date, not the clock, so daylight saving cannot shift a week.
const weekIndex = (date) => {
  const m = mondayOf(date);
  return Math.round(Date.UTC(m.getFullYear(), m.getMonth(), m.getDate()) / DAY / 7);
};

// Workouts so far this week, and how many weeks in a row had at least one.
// A streak is not broken by the current week being young: it counts from
// last week until this week's first workout lands.
export function weekStats(history, now = new Date()) {
  const weeks = new Set(history.map((e) => weekIndex(e.startedAt)));
  const current = weekIndex(now);
  const thisWeek = history.filter((e) => weekIndex(e.startedAt) === current).length;
  let streak = 0;
  for (let w = weeks.has(current) ? current : current - 1; weeks.has(w); w--) streak++;
  return { thisWeek, streak };
}

// The last few weeks as rows of seven days (Monday first), for the calendar.
//   [[{ date, count, today, future }, ...7], ...]
export function calendarWeeks(history, weeks = 5, now = new Date()) {
  const counts = new Map();
  for (const e of history) {
    const key = new Date(e.startedAt).toDateString();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const first = mondayOf(now);
  first.setDate(first.getDate() - 7 * (weeks - 1));
  const today = new Date(now).toDateString();
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = new Date(first);
      date.setDate(first.getDate() + w * 7 + d);
      const key = date.toDateString();
      return { date, count: counts.get(key) || 0, today: key === today, future: date > now && key !== today };
    }));
}
