// Built-in knowledge: muscle groups, common exercises, ready-made plans,
// and the parser that turns "Squat 3x10 60kg" into an exercise.

import { uid } from './store.js';

export const MUSCLES = [
  { id: 'chest', label: 'Chest' },
  { id: 'back', label: 'Back' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'biceps', label: 'Biceps' },
  { id: 'triceps', label: 'Triceps' },
  { id: 'quads', label: 'Quads' },
  { id: 'hamstrings', label: 'Hamstrings' },
  { id: 'glutes', label: 'Glutes' },
  { id: 'calves', label: 'Calves' },
  { id: 'core', label: 'Core' },
];

export const muscleLabel = (id) => MUSCLES.find((m) => m.id === id)?.label ?? id;

// Training one muscle also loads its helpers. Used when spacing out the week:
// a chest day the day before a triceps day is not real rest for the triceps.
export const SYNERGY = {
  chest: { triceps: 0.4, shoulders: 0.4 },
  back: { biceps: 0.4 },
  shoulders: { triceps: 0.3 },
  quads: { glutes: 0.3 },
  hamstrings: { glutes: 0.3 },
  glutes: { hamstrings: 0.2 },
};

const E = (name, muscles, timed = false) => ({ name, muscles, timed });

export const EXERCISES = [
  E('Bench press', ['chest']),
  E('Incline bench press', ['chest']),
  E('Dumbbell bench press', ['chest']),
  E('Incline dumbbell press', ['chest']),
  E('Chest press machine', ['chest']),
  E('Chest fly', ['chest']),
  E('Cable crossover', ['chest']),
  E('Push-ups', ['chest']),
  E('Dips', ['chest', 'triceps']),

  E('Pull-ups', ['back']),
  E('Chin-ups', ['back', 'biceps']),
  E('Lat pulldown', ['back']),
  E('Barbell row', ['back']),
  E('Dumbbell row', ['back']),
  E('Seated cable row', ['back']),
  E('T-bar row', ['back']),
  E('Deadlift', ['back', 'hamstrings', 'glutes']),
  E('Back extension', ['back', 'hamstrings']),
  E('Face pulls', ['shoulders', 'back']),

  E('Overhead press', ['shoulders']),
  E('Dumbbell shoulder press', ['shoulders']),
  E('Arnold press', ['shoulders']),
  E('Lateral raises', ['shoulders']),
  E('Front raises', ['shoulders']),
  E('Rear delt fly', ['shoulders']),
  E('Shrugs', ['shoulders']),

  E('Barbell curl', ['biceps']),
  E('Dumbbell curl', ['biceps']),
  E('Hammer curl', ['biceps']),
  E('Preacher curl', ['biceps']),
  E('Cable curl', ['biceps']),

  E('Triceps pushdown', ['triceps']),
  E('Skull crushers', ['triceps']),
  E('Overhead triceps extension', ['triceps']),
  E('Close-grip bench press', ['triceps', 'chest']),

  E('Squat', ['quads', 'glutes']),
  E('Front squat', ['quads', 'glutes']),
  E('Goblet squat', ['quads', 'glutes']),
  E('Leg press', ['quads', 'glutes']),
  E('Lunges', ['quads', 'glutes']),
  E('Bulgarian split squat', ['quads', 'glutes']),
  E('Leg extension', ['quads']),
  E('Leg curl', ['hamstrings']),
  E('Romanian deadlift', ['hamstrings', 'glutes']),
  E('Hip thrust', ['glutes']),
  E('Glute bridge', ['glutes']),
  E('Calf raises', ['calves']),
  E('Seated calf raises', ['calves']),

  E('Plank', ['core'], true),
  E('Side plank', ['core'], true),
  E('Crunches', ['core']),
  E('Hanging leg raises', ['core']),
  E('Russian twists', ['core']),
  E('Ab wheel rollout', ['core']),
  E('Cable crunch', ['core']),
  E('Dead bug', ['core']),
];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const singular = (s) => s.replace(/s\b/g, '');

export function findExercise(name) {
  const n = singular(norm(name));
  if (!n) return null;
  return EXERCISES.find((e) => singular(norm(e.name)) === n) ?? null;
}

// First matching rule wins, so the specific ones ("leg curl") sit above
// the general ones ("curl").
const RULES = [
  [/romanian|\brdl\b|good morning|nordic|hamstring|leg curl/, ['hamstrings', 'glutes']],
  [/deadlift/, ['back', 'hamstrings', 'glutes']],
  [/leg ext/, ['quads']],
  [/back ext|hyperext/, ['back', 'hamstrings']],
  [/hip thrust|glute|bridge|kickback/, ['glutes']],
  [/squat|leg press|lunge|step up|split/, ['quads', 'glutes']],
  [/calf|calves/, ['calves']],
  [/plank|crunch|sit up|\babs?\b|core|leg raise|knee raise|twist|rollout|dead bug|hollow/, ['core']],
  [/close grip/, ['triceps', 'chest']],
  [/tricep|pushdown|skull|\bdips?\b/, ['triceps']],
  [/curl/, ['biceps']],
  [/chin up/, ['back', 'biceps']],
  [/row|pull up|pulldown|pull down|\blats?\b/, ['back']],
  [/face pull|rear delt|reverse fly/, ['shoulders', 'back']],
  [/shoulder|overhead|\bohp\b|military|lateral|front raise|arnold|shrug|delt/, ['shoulders']],
  [/bench|chest|push up|press up|fly|flye|\bpec|crossover/, ['chest']],
  [/press/, ['shoulders']],
];

export function guessMuscles(name) {
  const lib = findExercise(name);
  if (lib) return [...lib.muscles];
  const n = norm(name);
  for (const [re, muscles] of RULES) if (re.test(n)) return [...muscles];
  return [];
}

export function makeExercise(name = '', sets = 3, reps = 10, weight = 0, timed = undefined) {
  const lib = findExercise(name);
  return {
    id: uid(),
    name,
    sets,
    reps,
    weight,
    timed: timed ?? !!lib?.timed,
    muscles: guessMuscles(name),
  };
}

// "Squat 3x10 60kg", "- Plank 3 x 45s", "2. Leg press: 3 sets of 12 @ 100 kg"
export function parseExerciseLines(text) {
  const out = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    let line = rawLine.replace(/^\s*(?:[-*•–]+|\d+[.)])\s*/, '').trim();
    if (!line) continue;

    let sets = 3;
    let reps = 10;
    let weight = 0;
    let timed;

    const w = line.match(/(\d+(?:[.,]\d+)?)\s*(kgs?|lbs?)\b/i);
    if (w) {
      weight = parseFloat(w[1].replace(',', '.'));
      line = line.replace(w[0], ' ');
    }

    const sr =
      line.match(/(\d+)\s*(?:x|×|\*)\s*(\d+)\s*(s|secs?|seconds?)?(?![a-z])/i) ||
      line.match(/(\d+)\s*sets?\s*(?:of|x|×|,|-)?\s*(\d+)\s*(s|secs?|seconds?)?(?![a-z])/i);
    if (sr) {
      sets = parseInt(sr[1], 10);
      reps = parseInt(sr[2], 10);
      if (sr[3]) timed = true;
      line = line.replace(sr[0], ' ');
    }

    const name = line
      .replace(/\breps?\b/gi, ' ')
      .replace(/[@:;,|()]+/g, ' ')
      .replace(/\s+-\s*$/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s-]+|[\s-]+$/g, '');
    if (!name) continue;

    out.push(makeExercise(name.slice(0, 100), clamp(sets, 1, 20), clamp(reps, 1, 999), clamp(weight, 0, 4400), timed));
  }
  return out;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// Ready-made plans. `week` lists the sessions for one week; the planner
// decides which days they land on.
export const PRESETS = [
  {
    id: 'ppl',
    name: 'Push · Pull · Legs',
    days: 3,
    blurb: 'Every muscle once a week. The classic.',
    workouts: [
      { name: 'Push day', exercises: [['Bench press', 3, 8], ['Overhead press', 3, 8], ['Incline dumbbell press', 3, 10], ['Lateral raises', 3, 12], ['Triceps pushdown', 3, 12]] },
      { name: 'Pull day', exercises: [['Lat pulldown', 3, 10], ['Barbell row', 3, 8], ['Seated cable row', 3, 10], ['Face pulls', 3, 15], ['Dumbbell curl', 3, 12]] },
      { name: 'Leg day', exercises: [['Squat', 3, 8], ['Romanian deadlift', 3, 10], ['Leg press', 3, 10], ['Leg curl', 3, 12], ['Calf raises', 3, 15]] },
    ],
    week: ['Push day', 'Pull day', 'Leg day'],
  },
  {
    id: 'full-body',
    name: 'Full body',
    days: 3,
    blurb: 'Same session three times a week. Simple and it works.',
    workouts: [
      { name: 'Full body', exercises: [['Squat', 3, 8], ['Bench press', 3, 8], ['Barbell row', 3, 8], ['Overhead press', 2, 10], ['Romanian deadlift', 2, 10], ['Plank', 3, 45]] },
    ],
    week: ['Full body', 'Full body', 'Full body'],
  },
  {
    id: 'upper-lower',
    name: 'Upper · Lower',
    days: 4,
    blurb: 'Each half of the body twice a week.',
    workouts: [
      { name: 'Upper body', exercises: [['Bench press', 3, 8], ['Barbell row', 3, 8], ['Overhead press', 3, 10], ['Lat pulldown', 3, 10], ['Dumbbell curl', 2, 12], ['Triceps pushdown', 2, 12]] },
      { name: 'Lower body', exercises: [['Squat', 3, 8], ['Romanian deadlift', 3, 10], ['Lunges', 3, 10], ['Leg curl', 3, 12], ['Calf raises', 3, 15], ['Plank', 3, 45]] },
    ],
    week: ['Upper body', 'Lower body', 'Upper body', 'Lower body'],
  },
  {
    id: 'split-4',
    name: 'Four-day split',
    days: 4,
    blurb: 'One focus per day, more time on each muscle.',
    workouts: [
      { name: 'Chest & triceps', exercises: [['Bench press', 3, 8], ['Incline dumbbell press', 3, 10], ['Chest fly', 3, 12], ['Triceps pushdown', 3, 12], ['Skull crushers', 3, 10]] },
      { name: 'Back & biceps', exercises: [['Lat pulldown', 3, 10], ['Barbell row', 3, 8], ['Seated cable row', 3, 10], ['Barbell curl', 3, 10], ['Hammer curl', 3, 12]] },
      { name: 'Legs', exercises: [['Squat', 3, 8], ['Leg press', 3, 10], ['Romanian deadlift', 3, 10], ['Leg curl', 3, 12], ['Calf raises', 3, 15]] },
      { name: 'Shoulders & core', exercises: [['Overhead press', 3, 8], ['Lateral raises', 3, 12], ['Rear delt fly', 3, 12], ['Hanging leg raises', 3, 10], ['Plank', 3, 45]] },
    ],
    week: ['Chest & triceps', 'Back & biceps', 'Legs', 'Shoulders & core'],
  },
  {
    id: 'starter',
    name: 'Two-day starter',
    days: 2,
    blurb: 'New to the gym? Two short machine-based sessions.',
    workouts: [
      { name: 'Starter A', exercises: [['Leg press', 3, 10], ['Chest press machine', 3, 10], ['Lat pulldown', 3, 10], ['Plank', 3, 30]] },
      { name: 'Starter B', exercises: [['Goblet squat', 3, 10], ['Seated cable row', 3, 10], ['Dumbbell shoulder press', 3, 10], ['Leg curl', 3, 12]] },
    ],
    week: ['Starter A', 'Starter B'],
  },
];
