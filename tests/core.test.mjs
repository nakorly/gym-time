// Run with: npm test   (plain Node, no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';

import { state, replaceState, importData, switchUnit, tidyWorkouts } from '../www/js/store.js';
import { PRESETS, guessMuscles, makeExercise, parseExerciseLines } from '../www/js/library.js';
import { arrange, gap, suggestToday } from '../www/js/planner.js';
import { modelSeconds, progress } from '../www/js/pace.js';
import { calendarWeeks, exerciseKey, exerciseProgress, plateBreakdown, suggestWeight, weekStats } from '../www/js/progress.js';
import { adjust, completeStep, currentStep, finishSession, skipExercise, startSession, undo } from '../www/js/session.js';

const workout = (name, ...exercises) => ({
  id: name,
  name,
  exercises: exercises.map(([n, sets = 3, reps = 10, weight = 0]) => makeExercise(n, sets, reps, weight)),
});

const dayOf = (res, name) => res.days.findIndex((w) => w?.name === name);

test('muscles are guessed from exercise names', () => {
  assert.deepEqual(guessMuscles('Bench press'), ['chest']);
  assert.deepEqual(guessMuscles('squats'), ['quads', 'glutes']);
  assert.deepEqual(guessMuscles('Seated leg curl'), ['hamstrings', 'glutes']);
  assert.deepEqual(guessMuscles('EZ bar curl'), ['biceps']);
  assert.deepEqual(guessMuscles('Leg extensions'), ['quads']);
  assert.deepEqual(guessMuscles('Machine shoulder press'), ['shoulders']);
  assert.deepEqual(guessMuscles('Something a physio invented'), []);
});

test('pasted lists are parsed', () => {
  const list = parseExerciseLines(`
    Squat 3x10 60kg
    - Plank 3 x 45s
    2. Leg press: 4 sets of 12 @ 100 kg
    Wall slides
    Dumbbell curl 3×12 7,5kg
  `);
  assert.equal(list.length, 5);
  assert.deepEqual([list[0].name, list[0].sets, list[0].reps, list[0].weight], ['Squat', 3, 10, 60]);
  assert.deepEqual([list[1].name, list[1].sets, list[1].reps, list[1].timed], ['Plank', 3, 45, true]);
  assert.deepEqual([list[2].name, list[2].sets, list[2].reps, list[2].weight], ['Leg press', 4, 12, 100]);
  assert.deepEqual([list[3].name, list[3].sets, list[3].reps, list[3].weight], ['Wall slides', 3, 10, 0]);
  assert.equal(list[4].weight, 7.5);
});

test('three unrelated days are spread across the week', () => {
  const [push, pull, legs] = PRESETS[0].workouts.map((w) => workout(w.name, ...w.exercises));
  const res = arrange([push, pull, legs]);
  const days = res.days.map((w, d) => (w ? d : null)).filter((d) => d != null);
  assert.deepEqual(days, [0, 2, 4]); // Mon, Wed, Fri
  assert.equal(res.sessionRest, 1);
  // Push and pull share the shoulders, so legs goes between them.
  assert.deepEqual(res.days.map((w) => w?.name).filter(Boolean), ['Push day', 'Leg day', 'Pull day']);
});

test('the same muscles never land on back-to-back days when avoidable', () => {
  const upper = workout('Upper', ['Bench press'], ['Barbell row'], ['Overhead press']);
  const lower = workout('Lower', ['Squat'], ['Romanian deadlift'], ['Calf raises']);
  const res = arrange([upper, lower, upper, lower]);
  const uppers = res.days.map((w, d) => (w?.name === 'Upper' ? d : null)).filter((d) => d != null);
  const lowers = res.days.map((w, d) => (w?.name === 'Lower' ? d : null)).filter((d) => d != null);
  assert.ok(Math.min(gap(uppers[0], uppers[1]), gap(uppers[1], uppers[0])) >= 3);
  assert.ok(Math.min(gap(lowers[0], lowers[1]), gap(lowers[1], lowers[0])) >= 3);
  assert.ok(res.muscleRest >= 2);
});

test('helper muscles count: arms are kept away from the days that pre-tire them', () => {
  const arms = workout('Arms', ['Barbell curl'], ['Hammer curl'], ['Triceps pushdown'], ['Skull crushers']);
  const chestBack = workout('Chest & back', ['Bench press'], ['Incline bench press'], ['Barbell row'], ['Lat pulldown']);
  // Only Mon, Tue and Fri are free: the two must not be Mon+Tue.
  const res = arrange([arms, chestBack], [true, true, false, false, true, false, false]);
  const a = dayOf(res, 'Arms');
  const b = dayOf(res, 'Chest & back');
  assert.ok(Math.min(gap(a, b), gap(b, a)) >= 3);
});

test('only free days are used, and too many workouts is refused', () => {
  const a = workout('A', ['Squat']);
  const b = workout('B', ['Bench press']);
  const res = arrange([a, b], [false, true, false, false, false, true, false]);
  assert.deepEqual(res.days.map((w) => w?.name ?? null), [null, 'A', null, null, null, 'B', null]);
  assert.equal(arrange([a, b, a], [true, true, false, false, false, false, false]), null);
});

test("today's suggestion follows the plan", () => {
  const a = workout('A', ['Squat']);
  const b = workout('B', ['Bench press']);
  const base = { workouts: [a, b], history: [] };
  const monday = new Date(2026, 10, 23, 18); // 23 Nov 2026 is a Monday
  const week = ['A', null, null, 'B', null, null, null];

  assert.deepEqual(pick(suggestToday({ ...base, week }, monday)), ['planned', 'A']);
  const tuesday = new Date(2026, 10, 24, 18);
  assert.deepEqual(pick(suggestToday({ ...base, week }, tuesday)), ['rest', 'B']);
  const sunday = new Date(2026, 10, 29, 9);
  assert.deepEqual(pick(suggestToday({ ...base, week }, sunday)), ['rest', 'A']);
  assert.equal(suggestToday({ ...base, week: Array(7).fill(null) }, monday).kind, 'none');
  const history = [{ workoutId: 'A', startedAt: new Date(2026, 10, 23, 7).getTime() }];
  assert.equal(suggestToday({ ...base, week, history }, monday).kind, 'done');

  function pick(s) {
    return [s.kind, s.workout?.name];
  }
});

test('later sets are expected to take longer than earlier ones', () => {
  const squat = makeExercise('Squat', 3, 10, 60);
  const second = modelSeconds(squat, 1, 3, 0.5);
  const third = modelSeconds(squat, 2, 3, 0.5);
  assert.ok(third > second * 1.25, `${third} vs ${second}`);
  // Same set, later in the workout, is slower.
  assert.ok(modelSeconds(squat, 1, 3, 1) > modelSeconds(squat, 1, 3, 0));
  // Curls are quicker than squats.
  assert.ok(modelSeconds(makeExercise('Dumbbell curl', 3, 10), 1, 3) < second);
});

test('a full session: adjust, undo, skip, finish, learn', () => {
  replaceState({});
  const w = workout('Legs', ['Squat', 3, 10, 60], ['Leg curl', 2, 12, 30]);
  state.workouts.push(w);
  // An older workout, so a heavier squat today counts as a personal best.
  state.history.push({ id: 'old', workoutId: w.id, name: 'Legs', startedAt: 1, endedAt: 2, sets: [{ name: 'Squat', setIndex: 0, reps: 10, weight: 60 }] });

  const t0 = 1_000_000;
  const s = startSession(w, 60, false);
  s.startedAt = t0;
  assert.equal(s.steps.length, 5);
  assert.ok(s.steps[2].est > s.steps[1].est, 'last squat set gets more time than the middle one');

  // Not linear: one of five sets done is not 20% of the bar.
  completeStep(s, t0 + 200_000);
  const p1 = progress(s, t0 + 200_000);
  assert.notEqual(Math.round(p1.workFrac * 100), 20);

  adjust(s, 'weight', 65);
  assert.equal(s.steps[2].weight, 65, 'new weight carries to the remaining sets');
  adjust(s, 'reps', 8);
  assert.equal(s.steps[2].reps, 10, 'reps are per set');
  completeStep(s, t0 + 400_000);

  undo(s);
  assert.equal(s.cursor, 1);
  assert.equal(s.lastTapAt, t0 + 200_000);
  completeStep(s, t0 + 400_000);
  completeStep(s, t0 + 650_000);

  skipExercise(s);
  assert.equal(currentStep(s), null);
  undo(s);
  assert.equal(currentStep(s).name, 'Leg curl');
  assert.equal(currentStep(s).setIndex, 0);
  completeStep(s, t0 + 800_000);
  completeStep(s, t0 + 950_000);
  assert.equal(progress(s, t0 + 950_000).workFrac, 1);

  const entry = finishSession(t0 + 950_000);
  assert.equal(state.session, null);
  assert.equal(entry.sets.length, 5);
  assert.deepEqual(entry.bests, [{ name: 'Squat', weight: 65, reps: 8 }]);
  assert.equal(state.workouts[0].exercises[0].weight, 65, 'next time starts from the weight used');
  assert.deepEqual(state.timing.squat[0], [200]);
  assert.equal(state.history[0].id, entry.id);
});

test('the bar says behind when the clock outruns the work', () => {
  replaceState({});
  const w = workout('Push', ['Bench press'], ['Overhead press'], ['Triceps pushdown']);
  const s = startSession(w, 30, false);
  const t0 = s.startedAt;
  completeStep(s, t0 + 4 * 60_000);
  const slow = progress(s, t0 + 20 * 60_000);
  assert.equal(slow.status, 'behind');
  assert.ok(slow.timeFrac > slow.workFrac);

  replaceState({});
  const s2 = startSession(w, 60, false);
  completeStep(s2, s2.startedAt + 3 * 60_000);
  assert.equal(progress(s2, s2.startedAt + 3 * 60_000).status, 'ahead');
});

const logged = (day, ...sets) => ({ id: `d${day}`, startedAt: day * 86_400_000, sets: sets.map(([name, reps, weight, timed = false]) => ({ name, reps, weight, timed })) });

test('exercise names fold the same way as on the server', () => {
  assert.equal(exerciseKey('Bench Presses'), 'bench pres');
  assert.equal(exerciseKey('  bench-press '), 'bench pres');
  assert.equal(exerciseKey('Squats'), 'squat');
  assert.equal(exerciseKey('Crunches'), 'crunch');
  assert.equal(exerciseKey('Lateral raises'), exerciseKey('lateral raise'));
  assert.equal(exerciseKey('Triceps pushdown'), 'tricep pushdown');
});

test('progress: the heaviest set of each workout, per exercise', () => {
  const history = [
    logged(3, ['Squat', 8, 70], ['Squat', 6, 75], ['Plank', 45, 0, true]),
    logged(1, ['squats', 8, 60], ['Squats', 8, 60], ['Push-ups', 12, 0]),
    logged(2, ['Bench press', 8, 40]),
  ];
  const [squat, bench] = exerciseProgress(history);
  assert.equal(squat.name, 'Squat');
  assert.deepEqual(squat.points.map((p) => [p.weight, p.reps]), [[60, 8], [75, 6]]);
  assert.deepEqual([squat.first.weight, squat.last.weight, squat.best.weight, squat.change], [60, 75, 75, 15]);
  assert.deepEqual([bench.name, bench.points.length, bench.change], ['Bench press', 1, 0]);
  assert.equal(exerciseProgress(history).length, 2, 'planks and bodyweight moves have no weight to chart');
});

test('a heavier weight is suggested only after every set was finished as planned', () => {
  const squat = { name: 'Squat', sets: 3, reps: 8, weight: 60 };
  const nailedIt = [logged(1, ['Squat', 8, 60], ['Squat', 8, 60], ['Squat', 9, 60])];
  assert.equal(suggestWeight(squat, nailedIt, 'kg'), 62.5);
  assert.equal(suggestWeight(squat, nailedIt, 'lb'), 65);

  assert.equal(suggestWeight(squat, [logged(1, ['Squat', 8, 60], ['Squat', 8, 60], ['Squat', 7, 60])], 'kg'), null, 'one rep short');
  assert.equal(suggestWeight(squat, [logged(1, ['Squat', 8, 60], ['Squat', 8, 60])], 'kg'), null, 'a set short');
  assert.equal(suggestWeight(squat, [logged(1, ['Bench press', 8, 60])], 'kg'), null, 'never done before');
  // Only the most recent time counts.
  assert.equal(suggestWeight(squat, [...nailedIt, logged(2, ['Squat', 5, 60], ['Squat', 5, 60], ['Squat', 5, 60])], 'kg'), null);
  // Small dumbbells go up in small jumps; bodyweight and timed moves never.
  assert.equal(suggestWeight({ name: 'Lateral raises', sets: 1, reps: 12, weight: 8 }, [logged(1, ['Lateral raises', 12, 8])], 'kg'), 9);
  assert.equal(suggestWeight({ name: 'Push-ups', sets: 1, reps: 12, weight: 0 }, [logged(1, ['Push-ups', 12, 0])], 'kg'), null);
  assert.equal(suggestWeight({ name: 'Plank', sets: 1, reps: 45, weight: 0, timed: true }, [logged(1, ['Plank', 45, 0, true])], 'kg'), null);
});

test('plates per side for barbell lifts, and only when the weight can be made', () => {
  assert.deepEqual(plateBreakdown('Bench press', 72.5, 'kg'), { bar: 20, perSide: [25, 1.25] });
  assert.deepEqual(plateBreakdown('Squats', 100, 'kg'), { bar: 20, perSide: [25, 15] });
  assert.deepEqual(plateBreakdown('Deadlift', 20, 'kg'), { bar: 20, perSide: [] });
  assert.deepEqual(plateBreakdown('Barbell row', 135, 'lb'), { bar: 45, perSide: [45] });
  assert.equal(plateBreakdown('Squat', 71, 'kg'), null, 'no plates make 25.5 a side');
  assert.equal(plateBreakdown('Squat', 15, 'kg'), null, 'lighter than the bar');
  assert.equal(plateBreakdown('Dumbbell bench press', 30, 'kg'), null);
  assert.equal(plateBreakdown('Goblet squat', 20, 'kg'), null);
  assert.equal(plateBreakdown('Lat pulldown', 60, 'kg'), null);
});

test('week count and streak; a quiet start to the week does not break the streak', () => {
  const wed = new Date(2026, 11, 23, 18); // Wednesday 23 Dec 2026
  const on = (y, m, d) => ({ startedAt: new Date(y, m, d, 18).getTime() });
  assert.deepEqual(weekStats([], wed), { thisWeek: 0, streak: 0 });
  // Two this week (Mon, Tue), one each of the two weeks before, then a gap.
  const history = [on(2026, 11, 21), on(2026, 11, 22), on(2026, 11, 16), on(2026, 11, 9), on(2026, 10, 20)];
  assert.deepEqual(weekStats(history, wed), { thisWeek: 2, streak: 3 });
  // Nothing yet this week: last week's run still stands.
  assert.deepEqual(weekStats(history.slice(2), wed), { thisWeek: 0, streak: 2 });
  // Nothing last week either: the streak is over.
  assert.deepEqual(weekStats([on(2026, 11, 9)], wed), { thisWeek: 0, streak: 0 });
});

test('the calendar is whole weeks, Monday first, ending with this week', () => {
  const wed = new Date(2026, 11, 23, 18);
  const weeks = calendarWeeks([{ startedAt: new Date(2026, 11, 21, 7).getTime() }, { startedAt: new Date(2026, 11, 21, 19).getTime() }], 5, wed);
  assert.equal(weeks.length, 5);
  assert.ok(weeks.every((w) => w.length === 7 && w[0].date.getDay() === 1));
  const thisWeek = weeks[4];
  assert.deepEqual(thisWeek.map((c) => c.count), [2, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(thisWeek.map((c) => c.today), [false, false, true, false, false, false, false]);
  assert.deepEqual(thisWeek.map((c) => c.future), [false, false, false, true, true, true, true]);
});

test('switching units converts stored weights instead of relabelling them', () => {
  replaceState({});
  state.workouts.push(workout('Legs', ['Squat', 3, 8, 100]));
  state.history.push({ id: 'h', name: 'Legs', startedAt: 1, endedAt: 2, bests: [{ name: 'Squat', weight: 100, reps: 8 }], sets: [{ name: 'Squat', reps: 8, weight: 100 }] });
  switchUnit('lb');
  assert.equal(state.settings.unit, 'lb');
  assert.equal(state.workouts[0].exercises[0].weight, 220.5);
  assert.deepEqual([state.history[0].sets[0].weight, state.history[0].bests[0].weight, state.history[0].unit], [220.5, 220.5, 'lb']);
  switchUnit('kg');
  assert.equal(state.history[0].sets[0].weight, 100);
});

test('just looking at a screen does not count as a change', () => {
  replaceState({});
  state.workouts.push(workout('Legs', ['Squat']));
  state.changedAt = 5;
  tidyWorkouts();
  assert.equal(state.changedAt, 5);
  state.workouts.push({ id: 'blank', name: '', exercises: [] });
  tidyWorkouts();
  assert.equal(state.workouts.length, 1, 'the abandoned blank workout is cleared away');
});

test('a backup file is tidied on the way in and cannot change how this phone unlocks', () => {
  replaceState({});
  state.settings.lockAuth = { type: 'pin', hash: 'mine' };
  importData(JSON.stringify({
    workouts: [{ id: 'w', name: 'Legs', exercises: [] }, null],
    history: [{ id: 'h', name: 'Legs', startedAt: 1, endedAt: 2, sets: [], synced: true }, { broken: true }],
    timing: null,
    week: ['w'],
    settings: { unit: 'lb', lockAuth: { type: 'pin', hash: 'theirs' }, lockMode: true },
  }));
  assert.equal(state.workouts.length, 1);
  assert.deepEqual(state.history.map((e) => [e.id, e.synced, e.bests]), [['h', undefined, []]]);
  assert.deepEqual(state.timing, {});
  assert.equal(state.week.length, 7);
  assert.deepEqual([state.settings.unit, state.settings.lockAuth.hash, state.settings.lockMode], ['lb', 'mine', false]);
  assert.throws(() => importData('{"hello":1}'), /not a Gym Time backup/);
});
