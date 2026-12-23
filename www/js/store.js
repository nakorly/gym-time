// Everything lives on the device, in one localStorage record. The app works
// fully without an account; when someone signs in, sync.js copies this record
// to their account in the background (see snapshot / applySnapshot below).

const KEY = 'gymtime:v1';

const memory = new Map();
const inMemory = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
// Even looking at localStorage can throw (private mode, sandboxed frames).
const storage = (() => {
  try {
    return typeof localStorage !== 'undefined' && localStorage ? localStorage : inMemory;
  } catch {
    return inMemory;
  }
})();

export function defaults() {
  return {
    version: 1,
    settings: {
      unit: 'kg',
      minutes: 60, // last chosen gym time
      lockMode: false, // locked mode is opt-in
      lockAuth: null, // { type: 'biometric', credId } | { type: 'pin', hash }
      availableDays: [true, true, true, true, true, true, true],
      installHintDismissed: false,
      theme: 'system', // 'system' follows the phone; or 'light' / 'dark'
      reminders: false, // "Is it gym time?" notifications on planned days (installed app only)
      reminderTime: '18:00',
    },
    workouts: [], // the "days": { id, name, exercises: [{ id, name, sets, reps, weight, timed, muscles }] }
    week: [null, null, null, null, null, null, null], // Monday..Sunday -> workout id
    planKind: null, // 'auto' (spaced out by the app) | 'manual' (exact schedule)
    history: [], // finished workouts, newest first
    timing: {}, // learned seconds per set: { [exercise key]: { [setIndex]: number[] } }
    session: null, // the workout in progress, if any
    account: null, // { email, username, sharing } once signed in
    changedAt: 0, // when anything here last changed...
    backedUpAt: 0, // ...and the changedAt that was last copied to the account
    backedUpFor: null, // ...and whose account that was
    backupStamp: null, // the account copy's timestamp as this phone last saw it
    restorePending: false, // signed in, but not yet decided between the account's copy and this phone's
    removedWorkouts: [], // ids of deleted history entries still to be removed from the account
    proofLines: null, // { exercise key: kg } from the server, so the app knows offline which lifts need a video
    proofLinesAt: 0,
  };
}

function load() {
  const base = defaults();
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return base;
    const data = JSON.parse(raw);
    return { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
  } catch {
    return base;
  }
}

export const state = load();

// quiet: bookkeeping that should not count as "the user changed something".
let warnedStorage = false;
export let onStorageTrouble = () => {};
export const setStorageTroubleHandler = (fn) => (onStorageTrouble = fn);

export function save({ quiet = false } = {}) {
  if (!quiet) state.changedAt = Date.now();
  try {
    storage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the app keeps working for this visit, but say so once.
    if (!warnedStorage) {
      warnedStorage = true;
      onStorageTrouble();
    }
  }
}

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function replaceState(data) {
  const base = defaults();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, base, data, { settings: { ...base.settings, ...(data?.settings || {}) } });
  save();
}

export const resetAll = () => replaceState({});

// What gets copied to the account: your plan, workouts, history and learned
// timings. Not the workout in progress, and not how this phone unlocks.
export function snapshot() {
  const { lockAuth, lockMode, installHintDismissed, ...settings } = state.settings;
  return { version: state.version, settings, workouts: state.workouts, week: state.week, planKind: state.planKind, history: state.history, timing: state.timing };
}

// Put a copy from the account onto this phone.
export function applySnapshot(data) {
  if (!data || !Array.isArray(data.workouts)) return;
  state.workouts = data.workouts;
  state.week = Array.isArray(data.week) ? data.week : state.week;
  state.planKind = data.planKind ?? null;
  state.history = Array.isArray(data.history) ? data.history : [];
  state.timing = data.timing || {};
  state.settings = { ...state.settings, ...(data.settings || {}) };
  state.changedAt = state.backedUpAt = Date.now();
  state.backedUpFor = state.account?.email ?? null;
  state.restorePending = false;
  save({ quiet: true });
}

export const exportData = () => JSON.stringify({ ...state, session: null, account: null }, null, 2);

export function importData(json) {
  const data = JSON.parse(json);
  if (!data || typeof data !== 'object' || !Array.isArray(data.workouts)) {
    throw new Error('That file is not a Gym Time backup.');
  }
  // Keep only what a backup should carry, in the shape the app expects. How
  // this phone unlocks and what it has synced are this phone's own business.
  const { lockAuth, lockMode, ...settings } = data.settings || {};
  replaceState({
    version: 1,
    settings: { ...settings, lockAuth: state.settings.lockAuth, lockMode: state.settings.lockMode },
    workouts: data.workouts.filter((w) => w && Array.isArray(w.exercises)),
    week: Array.isArray(data.week) && data.week.length === 7 ? data.week : Array(7).fill(null),
    planKind: data.planKind ?? null,
    history: (Array.isArray(data.history) ? data.history : []).filter((e) => e && Array.isArray(e.sets)).map(({ synced, syncFailed, ...e }) => ({ ...e, bests: e.bests || [] })),
    timing: data.timing && typeof data.timing === 'object' ? data.timing : {},
    session: null,
    account: state.account,
  });
}

// --- small helpers shared by the screens -----------------------------------

// Light, dark, or whatever the phone is set to.
export function applyTheme() {
  if (typeof document === 'undefined') return;
  const theme = state.settings.theme;
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

export const isRunnable = (w) => !!w && w.exercises.some((e) => e.name.trim());

export const workoutById = (id) => state.workouts.find((w) => w.id === id) ?? null;

export function deleteWorkout(id) {
  state.workouts = state.workouts.filter((w) => w.id !== id);
  state.week = state.week.map((x) => (x === id ? null : x));
  save();
}

// Drop the leftovers of abandoned edits: blank exercises, and workouts that
// were created but never given a name or an exercise.
export function tidyWorkouts() {
  let changed = false; // opening a screen must not count as "the user changed something"
  for (const w of state.workouts) {
    const named = w.exercises.filter((e) => e.name.trim());
    if (named.length !== w.exercises.length) {
      w.exercises = named;
      changed = true;
    }
  }
  const dead = state.workouts.filter((w) => !w.name.trim() && w.exercises.length === 0);
  for (const w of dead) deleteWorkout(w.id);
  let n = 1;
  for (const w of state.workouts) {
    if (!w.name.trim()) {
      while (state.workouts.some((x) => x.name === `Workout ${n}`)) n++;
      w.name = `Workout ${n}`;
      changed = true;
    }
  }
  if (changed) save();
}

const KG_PER_LB = 0.45359237;

// Switching between kg and lb converts every stored weight (to the nearest
// half), so 100 kg becomes 220.5 lb rather than "100 lb".
export function switchUnit(unit) {
  const from = state.settings.unit;
  if (unit === from) return;
  const convert = (w) => Math.round(((Number(w) || 0) * (unit === 'lb' ? 1 / KG_PER_LB : KG_PER_LB)) * 2) / 2;
  for (const w of state.workouts) for (const ex of w.exercises) ex.weight = convert(ex.weight);
  for (const entry of state.history) {
    if ((entry.unit ?? from) === unit) continue; // already recorded in the new unit
    for (const set of entry.sets) set.weight = convert(set.weight);
    for (const best of entry.bests || []) best.weight = convert(best.weight);
    entry.unit = unit;
  }
  state.settings.unit = unit;
  save();
}
