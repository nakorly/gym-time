// Ready-made plans: one tap gives you the workouts and a spaced-out week.

import { h, icon, openSheet, topbar } from '../dom.js';
import { back, goHome, replace } from '../nav.js';
import { state, save, uid, isRunnable } from '../store.js';
import { PRESETS, makeExercise } from '../library.js';
import { arrange } from '../planner.js';
import { DAY_SHORT, exSummary } from '../format.js';
import { whyLine } from './arrange.js';

function build(preset) {
  const workouts = preset.workouts.map((pw) => ({
    id: uid(),
    name: pw.name,
    exercises: pw.exercises.map(([name, sets, reps]) => makeExercise(name, sets, reps)),
  }));
  const items = preset.week.map((name) => workouts.find((w) => w.name === name));
  return { workouts, layout: arrange(items) };
}

function preview(preset) {
  const { workouts, layout } = build(preset);
  const replacing = state.workouts.some(isRunnable);

  openSheet((close) => [
    h('h2', {}, preset.name),
    h('p', { class: 'muted' }, preset.blurb),
    h('div', { class: 'mini-week' },
      layout.days.map((w, d) => h('div', { class: `mini-day ${w ? 'on' : ''}` }, h('span', {}, DAY_SHORT[d]), h('small', {}, w ? w.name : 'Rest')))),
    h('p', { class: 'why' }, icon('spark', 18), whyLine(layout)),
    workouts.map((w) =>
      h('div', { class: 'preset-day' },
        h('strong', {}, w.name),
        h('p', { class: 'muted' }, w.exercises.map((e) => `${e.name} ${exSummary(e)}`).join(' · ')))),
    replacing && h('p', { class: 'hint' }, 'This replaces your current week. Your own workouts stay in your list.'),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
      state.workouts.push(...workouts);
      state.week = layout.days.map((w) => w?.id ?? null);
      state.planKind = 'auto';
      save();
      close();
      goHome();
    } }, 'Use this plan'),
  ]);
}

export function presetsView() {
  return h('div', { class: 'screen' },
    topbar('Ready-made plans', back),
    h('p', { class: 'muted' }, 'Pick one. You can change any exercise later, and your weights are remembered as you go.'),
    h('div', { class: 'stack' },
      PRESETS.map((p) =>
        h('button', { class: 'choice', type: 'button', onclick: () => preview(p) },
          h('span', { class: 'choice-num' }, p.days, h('small', {}, 'days')),
          h('span', { class: 'choice-text' }, h('strong', {}, p.name), h('span', {}, p.blurb)),
          icon('chevron', 20)))));
}
