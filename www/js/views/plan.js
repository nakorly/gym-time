// Your week (which workout on which day) and your list of workouts.

import { h, icon, openSheet, topbar } from '../dom.js';
import { back, go, refresh } from '../nav.js';
import { state, save, isRunnable, tidyWorkouts, uid, workoutById } from '../store.js';
import { todayIndex } from '../planner.js';
import { estimateSeconds } from '../session.js';
import { DAY_NAMES, DAY_SHORT, roughMinutes } from '../format.js';

export const workoutMeta = (w) => {
  const n = w.exercises.filter((e) => e.name.trim()).length;
  if (!n) return 'No exercises yet';
  return `${n} ${n === 1 ? 'exercise' : 'exercises'} · about ${roughMinutes(estimateSeconds(w))} min`;
};

function chooseDay(d) {
  const set = (id, close) => {
    state.week[d] = id;
    state.planKind = 'manual';
    save();
    close();
    refresh();
  };
  openSheet((close) => [
    h('h2', {}, DAY_NAMES[d]),
    h('div', { class: 'stack' },
      state.workouts.filter(isRunnable).map((w) =>
        h('button', { class: `btn btn-quiet btn-row ${state.week[d] === w.id ? 'selected' : ''}`, type: 'button', onclick: () => set(w.id, close) },
          h('span', {}, w.name), state.week[d] === w.id && icon('check', 20))),
      h('button', { class: `btn btn-quiet btn-row ${state.week[d] ? '' : 'selected'}`, type: 'button', onclick: () => set(null, close) },
        h('span', {}, 'Rest day'), !state.week[d] && icon('check', 20))),
  ]);
}

export function planView() {
  tidyWorkouts();
  const runnable = state.workouts.filter(isRunnable);
  const today = todayIndex();

  const newWorkout = () => {
    const w = { id: uid(), name: '', exercises: [] };
    state.workouts.push(w);
    save();
    go('edit', { id: w.id });
  };

  const weekSection = runnable.length > 0 && h('section', {},
    h('div', { class: 'section-head' }, h('h2', {}, 'Your week'),
      state.planKind === 'auto' && h('span', { class: 'tag' }, 'Spaced for recovery')),
    h('div', { class: 'card rows' },
      DAY_SHORT.map((label, d) => {
        const w = workoutById(state.week[d]);
        return h('button', { class: `row ${d === today ? 'row-today' : ''}`, type: 'button', onclick: () => chooseDay(d) },
          h('span', { class: 'row-day' }, label),
          h('span', { class: `row-main ${w ? '' : 'muted'}` }, w ? w.name : 'Rest'),
          icon('chevron', 18));
      })),
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => go('arrange') }, icon('spark', 20), 'Space them out for me'),
    h('p', { class: 'hint' }, 'Tap a day to set it yourself, or let the app find the layout with the most rest for each muscle.'));

  return h('div', { class: 'screen' },
    topbar('Plan', back),
    weekSection,
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Your workouts')),
      state.workouts.length > 0 && h('div', { class: 'card rows' },
        state.workouts.map((w) =>
          h('button', { class: 'row', type: 'button', onclick: () => go('edit', { id: w.id }) },
            h('span', { class: 'row-main' }, h('strong', {}, w.name || 'Untitled'), h('small', {}, workoutMeta(w))),
            icon('chevron', 18)))),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: newWorkout }, icon('plus', 20), 'New workout'),
      h('button', { class: 'btn btn-text', type: 'button', onclick: () => go('presets') }, 'Browse ready-made plans')));
}
