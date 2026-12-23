// After "Yes": here is today's workout, a quick look, how long you have, GO.

import { h, icon, toggle, topbar } from '../dom.js';
import { back, go, redirect, replace } from '../nav.js';
import { state, save, isRunnable, workoutById } from '../store.js';
import { suggestToday } from '../planner.js';
import { estimateSeconds, startSession } from '../session.js';
import { DAY_NAMES, exSummary, roughMinutes } from '../format.js';
import { muscleLabel } from '../library.js';
import { engageLock, keepAwake } from '../lock.js';
import { isNative, native } from '../native.js';
import { openLockSetup } from './lockui.js';
import { workoutMeta } from './plan.js';

const PREVIEW_ROWS = 7;

export function gymView({ workoutId }) {
  let w = workoutById(workoutId);
  let lead = "Today's workout";

  if (!isRunnable(w)) {
    const s = suggestToday(state);
    if (s.kind === 'planned') {
      w = s.workout;
      lead = state.planKind === 'auto' ? 'Your plan has this for you today' : 'You scheduled this for today';
    } else if (s.kind === 'rest') {
      w = s.workout;
      lead = `Rest day on your plan. Next up, ${DAY_NAMES[s.dayIndex]}:`;
    } else {
      return redirect('pick', { doneToday: s.kind === 'done' ? s.workout.name : null });
    }
  }

  const exercises = w.exercises.filter((e) => e.name.trim());
  // The muscles it works hardest, by number of sets.
  const sets = new Map();
  for (const e of exercises) for (const m of e.muscles || []) sets.set(m, (sets.get(m) || 0) + (Number(e.sets) || 1));
  const muscles = [...sets].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => muscleLabel(m));
  const shown = exercises.slice(0, PREVIEW_ROWS);
  const estimate = roughMinutes(estimateSeconds(w));
  const settings = state.settings;
  let minutes = settings.minutes || 60;

  const minutesEl = h('strong', { class: 'time-value' });
  const fitEl = h('p', { class: 'hint center' });
  const drawTime = () => {
    minutesEl.textContent = `${minutes} min`;
    fitEl.textContent = estimate > minutes + 5 ? `Tight: this usually takes about ${estimate} min.` : `About ${estimate} min of work.`;
    fitEl.classList.toggle('warn-text', estimate > minutes + 5);
  };
  const bump = (by) => () => {
    minutes = Math.max(15, Math.min(180, minutes + by));
    drawTime();
  };
  drawTime();

  const lockHint = h('p', { class: 'hint' });
  const drawLock = () => {
    lockSwitch.classList.toggle('on', settings.lockMode);
    lockSwitch.setAttribute('aria-checked', String(settings.lockMode));
    lockHint.replaceChildren(settings.lockMode
      ? 'Start your music first. It keeps playing; everything else waits.'
      : 'Opt in to shut out everything but your workout.');
  };
  const lockSwitch = toggle(settings.lockMode, async () => {
    if (!settings.lockMode && !settings.lockAuth && !(await openLockSetup())) return;
    settings.lockMode = !settings.lockMode;
    save();
    drawLock();
  }, 'Locked mode');
  drawLock();

  const start = () => {
    settings.minutes = minutes;
    startSession(w, minutes, settings.lockMode);
    keepAwake();
    if (settings.lockMode) engageLock();
    replace('workout');
  };

  return h('div', { class: 'screen gym' },
    topbar('', back),
    h('div', { class: 'gym-head' },
      h('p', { class: 'lead' }, lead),
      h('h1', { class: 'gym-name' }, w.name),
      muscles.length > 0 && h('p', { class: 'gym-muscles' }, muscles.join(' · '))),
    h('div', { class: 'card preview' },
      shown.map((e) => h('div', { class: 'preview-row' }, h('span', {}, e.name), h('span', { class: 'muted' }, exSummary(e)))),
      exercises.length > shown.length && h('div', { class: 'preview-row muted' }, `+ ${exercises.length - shown.length} more`)),
    h('div', { class: 'time-pick' },
      h('button', { class: 'round round-lg', type: 'button', 'aria-label': '15 minutes less', onclick: bump(-15) }, icon('minus', 22)),
      h('div', { class: 'time-mid' }, h('small', {}, 'Time at the gym'), minutesEl),
      h('button', { class: 'round round-lg', type: 'button', 'aria-label': '15 minutes more', onclick: bump(15) }, icon('plus', 22))),
    fitEl,
    h('div', { class: 'card lock-row' },
      h('span', { class: 'lock-row-icon' }, icon('lock', 22)),
      h('div', { class: 'lock-row-text' }, h('strong', {}, 'Locked mode'), lockHint),
      lockSwitch),
    isNative() && h('button', { class: 'btn btn-text btn-inline', type: 'button', onclick: () => native.openMusicApp() }, icon('music', 18), 'Start my music first'),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn btn-primary btn-go', type: 'button', onclick: start }, 'GO'),
    h('button', { class: 'btn btn-text', type: 'button', onclick: () => go('pick') }, 'Do something else'));
}

// No plan for today (or you want something different): pick a day.
export function pickView({ doneToday }) {
  const workouts = state.workouts.filter(isRunnable);
  return h('div', { class: 'screen' },
    topbar('Pick a workout', back),
    doneToday && h('p', { class: 'muted' }, `${doneToday} is already done today. Going again?`),
    h('div', { class: 'stack' },
      workouts.map((w) =>
        h('button', { class: 'choice choice-big', type: 'button', onclick: () => go('gym', { workoutId: w.id }) },
          h('span', { class: 'choice-text' }, h('strong', {}, w.name), h('span', {}, workoutMeta(w))),
          icon('chevron', 20)))),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn btn-text', type: 'button', onclick: () => go('plan') }, 'Edit workouts'));
}
