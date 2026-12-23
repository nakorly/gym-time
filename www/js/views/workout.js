// The gym screen. One exercise, one big button. Tap it when the set is done.

import { buzz, h, icon, chooseSheet, toast } from '../dom.js';
import { goHome, refresh, replace } from '../nav.js';
import { state, save } from '../store.js';
import { progress } from '../pace.js';
import { adjust, completeStep, currentStep, discardSession, finishSession, nextExerciseName, skipExercise, undo } from '../session.js';
import { clock, num, targetLabel } from '../format.js';
import { plateBreakdown } from '../progress.js';
import { allowSleep, engageLock, releaseLock } from '../lock.js';
import { isNative, native } from '../native.js';
import { needsProof, signedIn } from '../sync.js';
import { clips } from '../clips.js';
import { canRecord, recordClip } from './recorder.js';
import { lockButton } from './lockui.js';

const pct = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(1)}%`;

// "- 20 +" with tap-to-type on the number and hold-to-repeat on the buttons.
function stepper({ label, value, step, max, suffix, onChange }) {
  let v = value;
  const show = () => `${num(v)}${suffix ? ` ${suffix}` : ''}`;
  const set = (next) => {
    v = Math.max(0, Math.min(max, Math.round(next * 100) / 100));
    valueBtn.textContent = show();
    onChange(v);
  };

  const valueBtn = h('button', { class: 'stepper-value', type: 'button', 'aria-label': `${label}: ${show()}. Tap to type.`, onclick: () => {
    const input = h('input', { class: 'stepper-input', type: 'text', inputmode: 'decimal', value: num(v), 'aria-label': label });
    const commit = () => {
      const n = parseFloat(input.value.replace(',', '.'));
      if (Number.isFinite(n)) set(n);
      input.replaceWith(valueBtn);
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    valueBtn.replaceWith(input);
    input.focus();
    input.select();
  } }, show());

  const holdButton = (iconName, by, aria) => {
    let delay = null;
    let repeat = null;
    const stop = () => {
      clearTimeout(delay);
      clearInterval(repeat);
    };
    const btn = h('button', { class: 'round', type: 'button', 'aria-label': aria }, icon(iconName, 20));
    btn.addEventListener('pointerdown', () => {
      stop(); // a second finger must not leave the first one's repeat running
      buzz();
      set(v + by);
      delay = setTimeout(() => (repeat = setInterval(() => set(v + by), 90)), 450);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(type, stop);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return btn;
  };

  return h('div', { class: 'stepper' },
    h('small', {}, label),
    h('div', { class: 'stepper-row' }, holdButton('minus', -step, `Less ${label}`), valueBtn, holdButton('plus', step, `More ${label}`)));
}

export function workoutView(_params, ctx) {
  const s = state.session;
  const step = currentStep(s);
  const unit = state.settings.unit;

  const finish = () => {
    // Nothing was actually done (every exercise skipped): that is not a workout.
    if (!s.steps.some((st) => st.doneAt && !st.skipped)) {
      discardSession();
      allowSleep();
      releaseLock();
      toast('Nothing ticked off, so nothing was saved.');
      return goHome();
    }
    const entry = finishSession();
    allowSleep();
    // The phone stays pinned until Finish on the next screen: Android locks
    // the phone the moment an app unpins itself, which would hide that screen.
    replace('done', { id: entry.id });
  };
  if (!step) {
    // Everything ticked or skipped (e.g. the app was closed on the last tap).
    queueMicrotask(finish);
    return h('div', { class: 'screen' });
  }

  // --- pace bar ---
  const fill = h('div', { class: 'pace-fill' });
  const marker = h('div', { class: 'pace-marker' });
  const bar = h('div', { class: 'pace-bar', role: 'progressbar', 'aria-label': 'Workout progress' }, fill, marker);
  const paceLabel = h('span', { class: 'pace-label' });
  const paceClock = h('span', { class: 'pace-clock' });
  const hint = h('span', { class: 'do-hint' }, 'Tap when done');

  const tick = () => {
    const now = Date.now();
    const p = progress(s, now);
    fill.style.width = pct(p.workFrac);
    marker.style.left = pct(p.timeFrac);
    bar.dataset.status = p.status;
    bar.setAttribute('aria-valuenow', String(Math.round(p.workFrac * 100)));
    paceLabel.textContent = p.label;
    paceLabel.dataset.status = p.status;
    paceClock.textContent = `${clock(p.elapsed)} of ${s.allottedMin} min`;
    // After a set, the button doubles as an easy-to-see rest clock. It only counts up; nothing beeps.
    hint.textContent = s.lastTapAt ? `Resting ${clock((now - s.lastTapAt) / 1000)} · tap when done` : 'Tap when done';
  };
  tick();
  const timer = setInterval(tick, 1000);
  ctx.onCleanup(() => clearInterval(timer));

  // --- the button ---
  const target = h('span', { class: 'do-target' }, targetLabel(step, unit));
  let busy = false;
  const done = () => {
    if (busy) return;
    busy = true;
    completeStep(s);
    buzz('success');
    doBtn.classList.add('is-done');
    doBtn.closest('.workout')?.classList.add('busy'); // no stray taps while the tick shows
    setTimeout(() => (currentStep(s) ? refresh() : finish()), 520);
  };
  const doBtn = h('button', { class: 'do', type: 'button', onclick: done },
    h('span', { class: 'do-set' }, step.setCount > 1 ? `Set ${step.setIndex + 1} of ${step.setCount}` : 'One set'),
    // One dot per set of this exercise: filled when done, ringed for the one you are on.
    step.setCount > 1 && h('span', { class: 'do-dots', 'aria-hidden': 'true' },
      Array.from({ length: step.setCount }, (_, i) => h('span', { class: i < step.setIndex ? 'dot done' : i === step.setIndex ? 'dot now' : 'dot' }))),
    h('span', { class: 'do-name' }, step.name),
    target,
    hint,
    h('span', { class: 'do-check', 'aria-hidden': 'true' }, icon('check', 96)));

  // --- a lift this heavy needs a video to count on the everyone board ---
  const film = h('button', { class: 'film', type: 'button', hidden: true, onclick: async () => {
    const key = await recordClip(`${step.name} · ${targetLabel(step, unit)}`);
    if (!key) return;
    if (step.clip) clips.remove(step.clip); // a retake replaces the first try
    step.clip = key;
    save();
    drawFilm();
  } });
  const drawFilm = () => {
    film.hidden = !(signedIn() && canRecord() && !step.timed && needsProof(step.name, step.weight, unit));
    film.classList.toggle('done', !!step.clip);
    film.replaceChildren(icon(step.clip ? 'check' : 'camera', 20), h('span', {}, step.clip ? 'Filmed. Tap to retake.' : 'Record-sized lift. Film it so it counts for everyone.'));
  };
  drawFilm();

  // --- adjust before you tap ---
  const plateNote = h('p', { class: 'plate-note', hidden: true });
  // Long figures ("8 × 72.5 kg") drop a size so they stay on one line.
  const redraw = () => {
    target.textContent = targetLabel(step, unit);
    target.classList.toggle('long', target.textContent.length > 9);
    drawFilm();
    const plates = step.timed ? null : plateBreakdown(step.name, step.weight, unit);
    plateNote.hidden = !plates;
    if (plates) plateNote.textContent = plates.perSide.length ? `Each side of the bar: ${plates.perSide.map(num).join(' + ')}` : 'Just the bar';
  };
  redraw();
  const adjusters = h('div', { class: 'adjust' },
    stepper({ label: step.timed ? 'Seconds' : 'Reps', value: step.reps, step: step.timed ? 5 : 1, max: 999, onChange: (v) => {
      adjust(s, 'reps', v);
      redraw();
    } }),
    !step.timed && stepper({ label: 'Weight', value: step.weight, step: unit === 'kg' ? 2.5 : 5, max: unit === 'kg' ? 2000 : 4400, suffix: unit, onChange: (v) => {
      adjust(s, 'weight', v);
      redraw();
    } }));

  // --- earned a heavier weight last time? offer it, once, on the first set ---
  const stepUp = step.suggest && step.weight < step.suggest &&
    h('button', { class: 'step-up', type: 'button', onclick: () => {
      adjust(s, 'weight', step.suggest);
      refresh();
    } }, icon('up', 18), h('span', {}, `You finished every set last time. Go up to ${num(step.suggest)} ${unit}?`));

  // --- top right: the lock (locked mode) or End (unlocked) ---
  const endWorkout = async () => {
    const anyDone = s.steps.some((st) => st.doneAt && !st.skipped);
    const choice = await chooseSheet({
      title: 'End this workout?',
      body: anyDone ? 'What you have done so far is saved.' : 'Nothing is ticked off yet, so nothing is saved.',
      options: [
        { label: 'Keep going', value: 'stay', kind: 'btn-primary' },
        anyDone ? { label: 'End and save', value: 'save' } : { label: 'End workout', value: 'discard' },
        anyDone && { label: 'Throw it away', value: 'discard', kind: 'btn-danger' },
      ].filter(Boolean),
    });
    if (choice === 'save') finish();
    if (choice === 'discard') {
      discardSession();
      allowSleep();
      releaseLock();
      goHome();
    }
  };
  const corner = s.locked
    ? lockButton(() => {
        s.locked = false;
        s.pinned = false;
        save();
        releaseLock();
        refresh();
      })
    : h('button', { class: 'btn-end', type: 'button', onclick: endWorkout }, 'End');

  // --- only in the installed app: the real pin, and the music buttons ---
  let pinBanner = null;
  let musicBar = null;
  if (isNative()) {
    // Shown once the user has said "No thanks" to the phone's own question.
    // (Remembered on the workout, so it does not flicker each time a set is ticked.)
    pinBanner = h('button', { class: 'pin-banner', type: 'button', hidden: !(s.locked && s.pinDeclined), onclick: () => {
      s.pinDeclined = false;
      s.pinPolls = 0;
      pinBanner.hidden = true;
      engageLock();
    } }, icon('lock', 18), 'Not pinned yet. Tap to pin your phone.');

    const title = h('span', { class: 'music-title' }, 'Music');
    const toggleIcon = h('span', { class: 'music-toggle' }, icon('play', 22));
    let playing = false;
    const showPlaying = (now) => {
      if (now === playing) return;
      playing = now;
      toggleIcon.replaceChildren(icon(playing ? 'pause' : 'play', 22));
    };
    const key = (action, label, content) =>
      h('button', { class: 'music-btn', type: 'button', 'aria-label': label, onclick: async () => {
        if (action === 'toggle') showPlaying(!playing); // feel instant; the poll corrects it
        await native.media(action);
        setTimeout(poll, 400);
      } }, content);
    musicBar = h('div', { class: 'music' },
      icon('music', 18), title,
      key('previous', 'Previous song', icon('prev', 22)),
      key('toggle', 'Play or pause', toggleIcon),
      key('next', 'Next song', icon('skip', 22)));

    const poll = async () => {
      const st = await native.status();
      if (!st || state.session !== s) return;
      showPlaying(!!st.playing);
      title.textContent = st.title ? [st.title, st.artist].filter(Boolean).join(' · ') : 'Music';

      if (!s.locked) return;
      if (st.pinned) {
        if (!s.pinned || s.pinDeclined) {
          s.pinned = true;
          s.pinDeclined = false;
          save();
        }
        pinBanner.hidden = true;
      } else if (s.pinned) {
        // Unpinned from outside the app (Android's own gesture).
        s.pinned = false;
        s.locked = false;
        save();
        toast('Phone unpinned. Locked mode is off.');
        refresh();
      } else if (!s.pinDeclined) {
        s.pinPolls = (s.pinPolls || 0) + 1; // polls since the workout wanted a pin and did not get one
        if (s.pinPolls > 4) {
          s.pinDeclined = true; // they said "No thanks" to the phone's question
          pinBanner.hidden = false;
        }
      }
    };
    poll();
    const pollTimer = setInterval(poll, 2000);
    ctx.onCleanup(() => clearInterval(pollTimer));
  }

  const next = nextExerciseName(s);
  const exerciseCount = s.steps[s.steps.length - 1].exIndex + 1;

  return h('div', { class: `screen workout ${s.locked ? 'locked' : ''}` },
    h('header', { class: 'workout-top' },
      h('div', {},
        h('div', { class: 'workout-name' }, s.locked && icon('lock', 14), s.name),
        h('div', { class: 'workout-count' }, `Exercise ${step.exIndex + 1} of ${exerciseCount}`)),
      corner),
    h('div', { class: 'pace' }, bar, h('div', { class: 'pace-text' }, paceLabel, paceClock)),
    pinBanner,
    stepUp,
    film,
    doBtn,
    adjusters,
    plateNote,
    musicBar,
    h('footer', { class: 'workout-foot' },
      h('button', { class: 'mini', type: 'button', disabled: s.cursor === 0, onclick: () => {
        undo(s);
        refresh();
      } }, icon('undo', 16), 'Undo'),
      h('div', { class: 'foot-mid' }, h('div', { class: 'next' }, next ? ['Next: ', h('strong', {}, next)] : 'Last exercise')),
      h('button', { class: 'mini', type: 'button', onclick: async () => {
        const yes = await chooseSheet({ title: `Skip ${step.name}?`, options: [{ label: 'Skip it', value: true }, { label: 'No, do it', value: false, kind: 'btn-primary' }] });
        if (!yes) return;
        skipExercise(s);
        if (currentStep(s)) refresh();
        else finish();
      } }, 'Skip', icon('skip', 16))));
}
