// Finish line, and the list of past workouts.

import { h, icon, topbar, chooseSheet } from '../dom.js';
import { back, goHome, redirect, refresh, replace } from '../nav.js';
import { clips } from '../clips.js';
import { calendarWeeks, exerciseProgress } from '../progress.js';
import { celebrate } from '../confetti.js';
import { shareWorkout } from '../sharecard.js';
import { state, save } from '../store.js';
import { volume } from '../session.js';
import { bigNumber, clock, niceDate, num } from '../format.js';
import { signedIn, syncNow } from '../sync.js';
import { releaseLock } from '../lock.js';
import { todayIndex } from '../planner.js';
import { DAY_NAMES } from '../format.js';
import { nativePlatform } from '../native.js';

const minutesOf = (e) => Math.max(1, Math.round((e.endedAt - e.startedAt) / 60000));

function focusLine(e) {
  if (!e.locked) return null;
  if (e.unlockedEarly) return 'You unlocked before the end.';
  if (e.leftCount > 0) return `Left the app ${e.leftCount === 1 ? 'once' : `${e.leftCount} times`} (${clock(e.awayMs / 1000)}).`;
  return 'Locked in the whole way through.';
}

export function doneView({ id }) {
  const e = state.history.find((x) => x.id === id);
  if (!e) return redirect('home');
  const unit = state.settings.unit;
  const mins = minutesOf(e);
  const vol = volume(e);
  const stat = (value, label) => h('div', { class: 'stat' }, h('strong', {}, value), h('span', {}, label));
  const focus = focusLine(e);
  const all = e.sets.length === e.setsPlanned;
  const bests = e.bests || []; // older entries may not have the field

  // Signed in: send it to the account now, and say so once it has landed.
  const filmed = e.sets.some((set) => set.clip);
  const saved = h('p', { class: 'focus', hidden: true }, icon('cloud', 16),
    (state.account?.sharing ? 'Saved and shared with your followers.' : 'Saved to your account.') + (filmed ? ' Your video is attached.' : ''));
  if (signedIn()) syncNow().then((result) => (saved.hidden = result !== 'ok'));

  // What the plan has next, so the session ends looking forward.
  let nextUp = null;
  for (let i = 1; i <= 7 && !nextUp; i++) {
    const day = (todayIndex() + i) % 7;
    const w = state.workouts.find((x) => x.id === state.week[day]);
    if (w) nextUp = `Next up: ${w.name}, ${i === 1 ? 'tomorrow' : i === 7 ? 'a week today' : `on ${DAY_NAMES[day]}`}.`;
  }

  // Finished everything, or set a new best: that deserves a moment.
  if (all || bests.length) setTimeout(celebrate, 250);

  return h('div', { class: 'screen done' },
    h('div', { class: 'done-main' },
      h('div', { class: 'done-badge' }, icon('check', 56)),
      h('h1', {}, all ? 'Done.' : 'Good work.'),
      h('p', { class: 'lead' }, e.name),
      h('div', { class: 'stats' },
        stat(`${mins}`, mins <= e.allottedMin ? `min of your ${e.allottedMin}` : `min (${mins - e.allottedMin} over)`),
        stat(`${e.sets.length}`, all ? 'sets' : `of ${e.setsPlanned} sets`),
        vol > 0 && stat(bigNumber(vol), `${unit} lifted`)),
      bests.map((b) => h('p', { class: 'best' }, icon('spark', 18), `New best: ${b.name} ${num(b.weight)} ${unit}`)),
      focus && h('p', { class: 'focus' }, icon('lock', 16), focus),
      saved,
      nextUp && h('p', { class: 'focus' }, icon('calendar', 16), nextUp)),
    e.locked && !e.unlockedEarly && nativePlatform() === 'android' && h('p', { class: 'hint center' }, 'Finish unpins your phone. Android may ask for your PIN.'),
    h('div', { class: 'done-actions' },
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => shareWorkout(e) }, icon('share', 20), 'Share'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
        releaseLock(); // let go of the phone (or of full screen, in a browser)
        goHome();
      } }, 'Finish')));
}

// A small trend line: the heaviest set of each of the last 12 workouts.
// Grey line, with only the latest point picked out in the accent colour.
function sparkline(points) {
  const W = 96;
  const H = 34;
  const PAD = 6;
  const shown = points.slice(-12);
  const weights = shown.map((p) => p.weight);
  const min = Math.min(...weights);
  const span = Math.max(...weights) - min || 1;
  const x = (i) => (shown.length === 1 ? W - PAD : PAD + (i * (W - 2 * PAD)) / (shown.length - 1));
  const y = (w) => (shown.length === 1 || span === 0 ? H / 2 : H - PAD - ((w - min) / span) * (H - 2 * PAD));
  const flat = weights.every((w) => w === weights[0]);
  const yy = (w) => (flat ? H / 2 : y(w));
  const last = shown.length - 1;
  return h('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' },
    shown.length > 1 && h('path', { class: 'spark-line', d: shown.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${yy(p.weight).toFixed(1)}`).join(' ') }),
    h('circle', { class: 'spark-now', cx: x(last).toFixed(1), cy: yy(shown[last].weight).toFixed(1), r: 4 }));
}

// The last five weeks at a glance: a filled square for each day you trained.
function calendar() {
  const weeks = calendarWeeks(state.history, 5);
  const total = weeks.flat().filter((c) => c.count).length;
  return h('div', { class: 'card cal', role: 'img', 'aria-label': `You trained on ${total} of the last 35 days` },
    h('div', { class: 'cal-head' }, h('strong', {}, 'Last 5 weeks'), h('span', { class: 'muted' }, `${total} ${total === 1 ? 'day' : 'days'} trained`)),
    h('div', { class: 'cal-grid', 'aria-hidden': 'true' },
      ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', { class: 'cal-day' }, d)),
      weeks.flat().map((c) => h('span', { class: `cal-cell ${c.count ? 'on' : ''} ${c.today ? 'today' : ''} ${c.future ? 'future' : ''}` }, c.date.getDate()))));
}

// "Progress": one card per exercise, most recently trained first.
function progressList(unit) {
  const items = exerciseProgress(state.history);
  if (!items.length) return h('p', { class: 'empty' }, 'Log a lift with a weight and its progress shows up here.');
  const kg = (w) => `${num(w)} ${unit}`;
  const change = (item) => {
    if (item.points.length < 2) return 'First time';
    if (item.change === 0) return 'Same as when you started';
    return `${item.change > 0 ? '▲' : '▼'} ${kg(Math.abs(item.change))} since you started`;
  };
  return h('div', { class: 'stack' },
    items.map((item) =>
      h('details', { class: 'card history-item progress-item' },
        h('summary', {},
          h('span', { class: 'row-main' }, h('strong', {}, item.name), h('small', {}, change(item))),
          sparkline(item.points),
          h('span', { class: 'progress-now' }, kg(item.last.weight), h('small', {}, `× ${num(item.last.reps)}`))),
        h('div', { class: 'history-sets' },
          h('div', { class: 'preview-row muted' }, h('span', {}, `Best ${kg(item.best.weight)} × ${num(item.best.reps)}`), h('span', {}, `${item.points.length} ${item.points.length === 1 ? 'workout' : 'workouts'}`)),
          [...item.points].reverse().slice(0, 12).map((p) =>
            h('div', { class: 'preview-row' }, h('span', {}, niceDate(p.at)), h('span', {}, `${kg(p.weight)} × ${num(p.reps)}`)))))));
}

export function historyView(params = {}) {
  const unit = state.settings.unit;
  const tab = params.tab === 'progress' ? 'progress' : 'workouts';

  // "Squat 10×60, 10×60, 8×65"
  const detail = (e) => {
    const byName = new Map();
    for (const set of e.sets) {
      const label = set.timed ? `${num(set.reps)}s` : set.weight > 0 ? `${num(set.reps)}×${num(set.weight)}` : `${num(set.reps)}`;
      byName.set(set.name, [...(byName.get(set.name) || []), label]);
    }
    return [...byName].map(([name, sets]) => h('div', { class: 'preview-row' }, h('span', {}, name), h('span', { class: 'muted' }, sets.join(', '))));
  };

  const tabBtn = (id, label) =>
    h('button', { class: `seg ${tab === id ? 'on' : ''}`, type: 'button', 'aria-pressed': String(tab === id), onclick: () => replace('history', { tab: id }) }, label);

  // Logged by mistake? A workout can be taken out of the history.
  const remove = async (e) => {
    const yes = await chooseSheet({
      title: `Delete ${e.name}, ${niceDate(e.startedAt).toLowerCase()}?`,
      body: state.account ? 'It comes out of your history, your progress, and off your friends’ feeds and the leaderboards.' : 'It comes out of your history and your progress.',
      options: [{ label: 'Delete', value: true, kind: 'btn-danger' }, { label: 'Keep it', value: false }],
    });
    if (!yes) return;
    for (const set of e.sets) if (set.clip) clips.remove(set.clip);
    state.history = state.history.filter((x) => x !== e);
    if (state.account) (state.removedWorkouts ??= []).push(e.id); // even if it was mid-upload
    save();
    syncNow();
    refresh();
  };

  return h('div', { class: 'screen' },
    topbar('History', back),
    state.history.length > 0 && h('div', { class: 'segs segs-wide' }, tabBtn('workouts', 'Workouts'), tabBtn('progress', 'Progress')),
    state.history.length === 0
      ? h('p', { class: 'empty' }, 'Your finished workouts will show up here.')
      : tab === 'progress'
      ? progressList(unit)
      : h('div', { class: 'stack' },
          calendar(),
          state.history.map((e) => {
            const vol = volume(e);
            return h('details', { class: 'card history-item' },
              h('summary', {},
                h('span', { class: 'row-main' }, h('strong', {}, e.name), h('small', {}, `${niceDate(e.startedAt)} · ${minutesOf(e)} min · ${e.sets.length} ${e.sets.length === 1 ? 'set' : 'sets'}${vol > 0 ? ` · ${bigNumber(vol)} ${unit}` : ''}`)),
                e.locked && !e.unlockedEarly && icon('lock', 16),
                icon('chevron', 18)),
              h('div', { class: 'history-sets' }, detail(e),
                h('div', { class: 'history-actions' },
                  h('button', { class: 'mini', type: 'button', onclick: () => shareWorkout(e) }, icon('share', 16), 'Share'),
                  h('button', { class: 'mini danger-text', type: 'button', onclick: () => remove(e) }, icon('trash', 16), 'Delete'))));
          })));
}
