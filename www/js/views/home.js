// The first screen: one question, one button.

import { h, icon } from '../dom.js';
import { go } from '../nav.js';
import { state, save, isRunnable, tidyWorkouts, uid } from '../store.js';
import { sameDay, suggestToday, todayIndex } from '../planner.js';
import { DAY_NAMES } from '../format.js';
import { cloudEnabled } from '../cloud.js';
import { weekStats } from '../progress.js';
import { installChip } from '../install.js';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Monday..Sunday dots: ring = planned, filled = done.
function weekStrip() {
  const today = todayIndex();
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - today);
  return h('div', { class: 'week-strip', 'aria-hidden': 'true' },
    LETTERS.map((letter, d) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + d);
      const done = state.history.some((e) => sameDay(e.startedAt, date));
      const planned = !!state.week[d];
      return h('div', { class: `week-day ${d === today ? 'today' : ''}` },
        h('span', { class: 'week-letter' }, letter),
        h('span', { class: `week-dot ${done ? 'done' : planned ? 'planned' : ''}` }, done && icon('check', 12)));
    }));
}

// "2 of 3 this week · 4 weeks in a row": quiet encouragement, no nagging.
function weekLine() {
  const { thisWeek, streak } = weekStats(state.history);
  const planned = state.week.filter(Boolean).length;
  const parts = [];
  if (planned) parts.push(`${Math.min(thisWeek, planned)} of ${planned} this week`);
  else if (thisWeek) parts.push(`${thisWeek} this week`);
  if (streak >= 2) parts.push(`${streak} weeks in a row`);
  return parts.length ? h('p', { class: 'week-line' }, parts.join(' · ')) : null;
}

function todayLine() {
  const s = suggestToday(state);
  if (s.kind === 'planned') return ['Today: ', h('strong', {}, s.workout.name)];
  if (s.kind === 'done') return [h('strong', {}, s.workout.name), ' is done for today. Nice.'];
  if (s.kind === 'rest') return ['Rest day. Next up: ', h('strong', {}, s.workout.name), ` on ${DAY_NAMES[s.dayIndex]}`];
  return 'Pick any workout from your list.';
}

function tabs() {
  const tab = (name, label, route) => h('button', { class: 'tab', type: 'button', onclick: () => go(route) }, icon(name, 22), h('span', {}, label));
  return h('nav', { class: 'tabs' }, tab('calendar', 'Plan', 'plan'), cloudEnabled() && tab('users', 'Friends', 'friends'), tab('clock', 'History', 'history'), tab('sliders', 'Settings', 'settings'));
}

// Nothing set up yet: three ways in, mirroring how people actually plan.
function welcome() {
  const card = (iconName, title, text, onclick) =>
    h('button', { class: 'choice', type: 'button', onclick },
      h('span', { class: 'choice-icon' }, icon(iconName, 24)),
      h('span', { class: 'choice-text' }, h('strong', {}, title), h('span', {}, text)),
      icon('chevron', 20));

  return h('div', { class: 'screen welcome' },
    h('div', { class: 'welcome-head' },
      h('div', { class: 'brand' }, icon('dumbbell', 22), 'Gym Time'),
      h('h1', {}, 'Plan now.', h('br'), 'Just tap at the gym.'),
      h('p', { class: 'muted' }, 'Set up your week once. How do you want to start?')),
    h('div', { class: 'stack' },
      card('spark', 'Give me a plan', 'Pick a ready-made routine. One tap and you are set.', () => go('presets')),
      card('calendar', 'I know my days', 'Add your own workouts and get them spaced out for the best recovery.', () => {
        // Plan first, so "back" from the editor lands on the week.
        go('plan');
        const w = { id: uid(), name: '', exercises: [] };
        state.workouts.push(w);
        save();
        go('edit', { id: w.id });
      }),
      card('list', 'I have an exact schedule', 'From a coach or physio? Put each workout on its day.', () => go('plan'))),
    h('button', { class: 'btn btn-text', type: 'button', onclick: () => go('settings') }, 'Settings'));
}

export function homeView() {
  tidyWorkouts();
  if (!state.workouts.some(isRunnable)) return welcome();

  return h('div', { class: 'screen home' },
    h('div', { class: 'home-top' }, weekStrip(), weekLine()),
    h('main', { class: 'home-main' },
      h('h1', { class: 'home-q' }, 'Is it gym time?'),
      h('button', { class: 'yes', type: 'button', onclick: () => go('gym') }, 'Yes'),
      h('p', { class: 'home-today' }, todayLine()),
      installChip(state.settings.installHintDismissed, () => {
        state.settings.installHintDismissed = true;
        save();
      })),
    tabs());
}
