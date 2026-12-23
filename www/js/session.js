// A workout in progress: one "step" per set, a cursor, and nothing else.

import { state, save, uid, workoutById } from './store.js';
import { estimate, timingKey } from './pace.js';
import { suggestWeight } from './progress.js';
import { clips } from './clips.js';

const clampSets = (n) => Math.max(1, Math.min(20, Math.round(Number(n) || 1)));

export function buildSteps(workout, timing = state.timing) {
  const exercises = workout.exercises.filter((e) => e.name.trim());
  const totalSets = exercises.reduce((n, e) => n + clampSets(e.sets), 0);
  const steps = [];
  let k = 0;
  exercises.forEach((ex, exIndex) => {
    const setCount = clampSets(ex.sets);
    const suggest = suggestWeight(ex, state.history, state.settings.unit);
    for (let setIndex = 0; setIndex < setCount; setIndex++) {
      const position = totalSets > 1 ? k / (totalSets - 1) : 0;
      steps.push({
        exIndex,
        exId: ex.id,
        name: ex.name.trim(),
        timed: !!ex.timed,
        setIndex,
        setCount,
        targetReps: Number(ex.reps) || 0,
        targetWeight: Number(ex.weight) || 0,
        reps: Number(ex.reps) || 0,
        weight: Number(ex.weight) || 0,
        est: estimate(ex, setIndex, setCount, position, exIndex === 0, timing),
        suggest: setIndex === 0 ? suggest : null, // "you nailed it last time, go heavier?"

        doneAt: null,
        seconds: null,
        skipped: false,
      });
      k++;
    }
  });
  return steps;
}

export const estimateSeconds = (workout) => buildSteps(workout).reduce((sum, s) => sum + s.est, 0);

export function startSession(workout, minutes, locked) {
  state.session = {
    id: uid(),
    workoutId: workout.id,
    name: workout.name,
    startedAt: Date.now(),
    allottedMin: minutes,
    locked: !!locked,
    startedLocked: !!locked,
    steps: buildSteps(workout),
    cursor: 0,
    lastTapAt: null,
    hiddenAt: null,
    leftCount: 0,
    awayMs: 0,
  };
  save();
  return state.session;
}

export const currentStep = (s) => s.steps[s.cursor] ?? null;

export const setsLeft = (s) => s.steps.length - s.cursor;

export function nextExerciseName(s) {
  const cur = currentStep(s);
  if (!cur) return null;
  return s.steps.slice(s.cursor).find((st) => st.exIndex !== cur.exIndex)?.name ?? null;
}

// Change the reps or weight of the set you are about to tick off.
// A new weight carries to the rest of this exercise; reps are just this set.
export function adjust(s, field, value) {
  const cur = currentStep(s);
  if (!cur) return;
  cur[field] = value;
  if (field === 'weight') {
    for (let i = s.cursor + 1; i < s.steps.length && s.steps[i].exIndex === cur.exIndex; i++) {
      s.steps[i].weight = value;
    }
  }
  save();
}

export function completeStep(s, now = Date.now()) {
  const cur = currentStep(s);
  if (!cur) return;
  cur.doneAt = now;
  cur.seconds = (now - (s.lastTapAt ?? s.startedAt)) / 1000;
  s.lastTapAt = now;
  s.cursor++;
  save();
}

export function skipExercise(s) {
  const cur = currentStep(s);
  if (!cur) return;
  while (s.cursor < s.steps.length && s.steps[s.cursor].exIndex === cur.exIndex) {
    s.steps[s.cursor].skipped = true;
    s.cursor++;
  }
  save();
}

export function undo(s) {
  if (s.cursor === 0) return;
  s.cursor--;
  const st = s.steps[s.cursor];
  if (st.skipped) {
    // Take back the whole skip, not one set of it.
    st.skipped = false;
    while (s.cursor > 0 && s.steps[s.cursor - 1].skipped && s.steps[s.cursor - 1].exIndex === st.exIndex) {
      s.cursor--;
      s.steps[s.cursor].skipped = false;
    }
  } else {
    st.doneAt = null;
    st.seconds = null;
    const prev = s.steps.slice(0, s.cursor).reverse().find((x) => x.doneAt);
    s.lastTapAt = prev ? prev.doneAt : null;
  }
  save();
}

export function discardSession() {
  for (const st of state.session?.steps ?? []) if (st.clip) clips.remove(st.clip);
  state.session = null;
  save();
}

// Close the session, remember what happened, and learn from it.
export function finishSession(now = Date.now()) {
  const s = state.session;
  if (!s) return null;
  const done = s.steps.filter((st) => st.doneAt && !st.skipped);
  for (const st of s.steps) if (st.clip && !done.includes(st)) clips.remove(st.clip);

  // Personal bests: heavier than anything logged before for that exercise.
  const before = {};
  for (const h of state.history) {
    for (const set of h.sets || []) {
      const k = timingKey(set.name);
      before[k] = Math.max(before[k] ?? 0, set.weight || 0);
    }
  }
  const bests = {};
  for (const st of done) {
    const k = timingKey(st.name);
    if (!(k in before) || st.timed || st.weight <= before[k]) continue;
    if (!bests[k] || st.weight > bests[k].weight) bests[k] = { name: st.name, weight: st.weight, reps: st.reps };
  }

  const entry = {
    id: s.id,
    workoutId: s.workoutId,
    name: s.name,
    startedAt: s.startedAt,
    endedAt: now,
    allottedMin: s.allottedMin,
    unit: state.settings.unit, // the unit these weights were lifted in
    locked: s.startedLocked,
    unlockedEarly: s.startedLocked && !s.locked,
    leftCount: s.leftCount,
    awayMs: s.awayMs,
    setsPlanned: s.steps.length,
    sets: done.map((st) => ({
      name: st.name,
      setIndex: st.setIndex,
      reps: st.reps,
      weight: st.weight,
      timed: st.timed,
      seconds: Math.round(st.seconds),
      ...(st.clip ? { clip: st.clip } : {}), // a video filmed for this set, waiting to be attached
    })),
    bests: Object.values(bests),
  };

  // Learn how long each set really takes, for a smarter progress bar next time.
  for (const st of done) {
    if (!(st.seconds >= 15 && st.seconds <= 1200)) continue;
    const k = timingKey(st.name);
    const bySet = (state.timing[k] ??= {});
    const samples = (bySet[st.setIndex] ??= []);
    samples.push(Math.round(st.seconds));
    if (samples.length > 6) samples.shift();
  }

  // The weight you used becomes next time's starting weight.
  const workout = workoutById(s.workoutId);
  if (workout) {
    for (const st of done) {
      const ex = workout.exercises.find((e) => e.id === st.exId);
      if (ex) ex.weight = st.weight;
    }
  }

  state.history.unshift(entry);
  state.session = null;
  save();
  return entry;
}

export const volume = (entry) =>
  entry.sets.reduce((sum, set) => sum + (set.timed ? 0 : (set.reps || 0) * (set.weight || 0)), 0);
