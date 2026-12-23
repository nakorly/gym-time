// "Space them out for me": say how often you want each workout and which
// days you can go, and get the week with the most recovery.

import { h, icon, topbar } from '../dom.js';
import { back } from '../nav.js';
import { state, save, isRunnable } from '../store.js';
import { arrange } from '../planner.js';
import { DAY_NAMES, DAY_SHORT } from '../format.js';

export function whyLine(res) {
  const days = (n) => `${n} full ${n === 1 ? 'day' : 'days'}`;
  if (res.sessions === 1) return 'One session a week: plenty of rest all round.';
  if (res.muscleRest != null) {
    if (res.muscleRest === 0) return 'Tight week: some muscles are trained on back-to-back days. Free up a day for more rest.';
    return `Every muscle gets at least ${days(res.muscleRest)} off before it is trained again.`;
  }
  if (res.sessionRest === 0) return 'No muscle is trained twice, but some sessions are back to back.';
  return `No muscle is trained twice in the week, and there is at least ${days(res.sessionRest)} of rest between sessions.`;
}

export function arrangeView() {
  const workouts = state.workouts.filter(isRunnable);
  const inWeek = (id) => state.week.filter((x) => x === id).length;
  const anyPlanned = workouts.some((w) => inWeek(w.id) > 0);
  const counts = Object.fromEntries(workouts.map((w) => [w.id, anyPlanned ? inWeek(w.id) : 1]));
  const available = [...state.settings.availableDays];
  let result = null;

  const out = h('div', { class: 'stack' });
  const useBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
    state.week = result.days.map((w) => w?.id ?? null);
    state.planKind = 'auto';
    state.settings.availableDays = available;
    save();
    back();
  } }, 'Use this week');

  function compute() {
    const items = workouts.flatMap((w) => Array(counts[w.id]).fill(w));
    const free = available.filter(Boolean).length;
    result = null;
    useBtn.disabled = true;
    if (!items.length) return out.replaceChildren(h('p', { class: 'hint' }, 'Add at least one workout to the week.'));
    if (items.length > free) {
      return out.replaceChildren(h('p', { class: 'warn' }, `That is ${items.length} sessions but only ${free} free ${free === 1 ? 'day' : 'days'}. Free up a day or drop a session.`));
    }
    result = arrange(items, available);
    useBtn.disabled = false;
    out.replaceChildren(
      h('div', { class: 'card rows' },
        result.days.map((w, d) =>
          h('div', { class: 'row row-static' },
            h('span', { class: 'row-day' }, DAY_SHORT[d]),
            h('span', { class: `row-main ${w ? '' : 'muted'}` }, w ? w.name : 'Rest')))),
      h('p', { class: 'why' }, icon('spark', 18), whyLine(result)));
  }

  const counter = (w) => {
    const value = h('span', { class: 'count' }, `${counts[w.id]}×`);
    const bump = (by) => () => {
      counts[w.id] = Math.max(0, Math.min(7, counts[w.id] + by));
      value.textContent = `${counts[w.id]}×`;
      compute();
    };
    return h('div', { class: 'row row-static' },
      h('span', { class: 'row-main' }, w.name),
      h('button', { class: 'round', type: 'button', 'aria-label': `Less ${w.name}`, onclick: bump(-1) }, icon('minus', 18)),
      value,
      h('button', { class: 'round', type: 'button', 'aria-label': `More ${w.name}`, onclick: bump(1) }, icon('plus', 18)));
  };

  const dayChip = (d) => {
    const chip = h('button', { class: `day-chip ${available[d] ? 'on' : ''}`, type: 'button', 'aria-label': DAY_NAMES[d], 'aria-pressed': String(available[d]), onclick: () => {
      available[d] = !available[d];
      chip.classList.toggle('on', available[d]);
      chip.setAttribute('aria-pressed', String(available[d]));
      compute();
    } }, DAY_SHORT[d][0]);
    return chip;
  };

  compute();

  return h('div', { class: 'screen' },
    topbar('Space them out', back),
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Times per week')),
      h('div', { class: 'card rows' }, workouts.map(counter))),
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Days you can go')),
      h('div', { class: 'day-chips' }, DAY_SHORT.map((_, d) => dayChip(d)))),
    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Your best week')),
      out),
    h('div', { class: 'spacer' }),
    useBtn);
}
