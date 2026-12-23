// Build or change one workout ("chest day", "what the physio gave me").

import { h, icon, iconButton, openSheet, topbar, toast, chooseSheet } from '../dom.js';
import { back, redirect } from '../nav.js';
import { state, save, deleteWorkout, workoutById } from '../store.js';
import { EXERCISES, MUSCLES, findExercise, guessMuscles, makeExercise, muscleLabel, parseExerciseLines } from '../library.js';

const toNumber = (text, max) => {
  const n = parseFloat(String(text).replace(',', '.'));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
};

const muscleText = (ex) => (ex.muscles?.length ? ex.muscles.map(muscleLabel).join(' · ') : 'Tag muscles');

function pickMuscles(ex, onDone) {
  openSheet(
    (close) => [
      h('h2', {}, 'Which muscles?'),
      h('p', { class: 'muted' }, 'Used to space your workouts out for recovery.'),
      h('div', { class: 'chips' },
        MUSCLES.map((m) => {
          const chip = h('button', { class: `chip ${ex.muscles.includes(m.id) ? 'on' : ''}`, type: 'button', onclick: () => {
            ex.muscles = ex.muscles.includes(m.id) ? ex.muscles.filter((x) => x !== m.id) : [...ex.muscles, m.id];
            ex.musclesSet = true;
            chip.classList.toggle('on');
            save();
          } }, m.label);
          return chip;
        })),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: close }, 'Done'),
    ],
    { onClose: onDone },
  );
}

function pasteList(w, onAdded) {
  openSheet((close) => {
    const area = h('textarea', { class: 'text-input', rows: 7, placeholder: 'Squat 3x10 60kg\nLeg press 3x12 100kg\nPlank 3x45s', 'aria-label': 'Exercises, one per line' });
    return [
      h('h2', {}, 'Paste a list'),
      h('p', { class: 'muted' }, 'One exercise per line. Sets, reps and weight are picked up if they are there.'),
      area,
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
        const found = parseExerciseLines(area.value);
        if (!found.length) return toast('Nothing to add yet');
        w.exercises.push(...found);
        save();
        close();
        onAdded();
      } }, 'Add these'),
    ];
  });
}

export function editView({ id }) {
  const w = workoutById(id);
  if (!w) return redirect('plan');
  const unit = state.settings.unit;
  const list = h('div', { class: 'stack' });

  const numField = (ex, field, label, max) =>
    h('input', { class: 'num', type: 'text', inputmode: 'decimal', value: ex[field] || (field === 'weight' ? '' : 0), placeholder: field === 'weight' ? '0' : '', 'aria-label': label,
      onfocus: (e) => e.target.select(),
      oninput: (e) => {
        ex[field] = toNumber(e.target.value, max);
        save();
      } });

  function row(ex, i) {
    const muscles = h('button', { class: 'link-chip', type: 'button', onclick: () => pickMuscles(ex, () => (muscles.textContent = muscleText(ex))) }, muscleText(ex));
    const repsUnit = h('button', { class: 'unit-toggle', type: 'button', 'aria-label': 'Switch between reps and seconds', onclick: () => {
      ex.timed = !ex.timed;
      repsUnit.textContent = ex.timed ? 'sec' : 'reps';
      save();
    } }, ex.timed ? 'sec' : 'reps');

    return h('div', { class: 'card ex-card' },
      h('div', { class: 'ex-head' },
        h('input', { class: 'ex-name', type: 'text', value: ex.name, placeholder: 'Exercise', list: 'exercise-names', autocomplete: 'off', autocapitalize: 'sentences', maxlength: 100, 'aria-label': 'Exercise name',
          oninput: (e) => {
            ex.name = e.target.value;
            save();
          },
          onchange: () => {
            if (!ex.musclesSet) ex.muscles = guessMuscles(ex.name);
            if (findExercise(ex.name)?.timed) ex.timed = true;
            muscles.textContent = muscleText(ex);
            repsUnit.textContent = ex.timed ? 'sec' : 'reps';
            save();
          } }),
        i > 0 && iconButton('up', 'Move up', () => {
          [w.exercises[i - 1], w.exercises[i]] = [w.exercises[i], w.exercises[i - 1]];
          save();
          draw();
        }),
        iconButton('x', 'Remove exercise', () => {
          w.exercises.splice(i, 1);
          save();
          draw();
        })),
      h('div', { class: 'ex-nums' },
        numField(ex, 'sets', 'Sets', 20), h('span', {}, 'sets ×'),
        numField(ex, 'reps', 'Reps', 999), repsUnit,
        numField(ex, 'weight', 'Weight', unit === 'kg' ? 2000 : 4400), h('span', {}, unit)),
      muscles);
  }

  function draw() {
    list.replaceChildren(...w.exercises.map(row));
  }
  draw();

  const addExercise = () => {
    w.exercises.push(makeExercise(''));
    save();
    draw();
    list.lastElementChild?.querySelector('.ex-name')?.focus();
  };

  const remove = async () => {
    const yes = await chooseSheet({
      title: `Delete ${w.name || 'this workout'}?`,
      body: 'It also comes off your week. Past workouts stay in your history.',
      options: [{ label: 'Delete', value: true, kind: 'btn-danger' }, { label: 'Keep it', value: false }],
    });
    if (!yes) return;
    deleteWorkout(w.id);
    back();
  };

  return h('div', { class: 'screen' },
    topbar('Workout', back, iconButton('trash', 'Delete workout', remove)),
    h('input', { class: 'title-input', type: 'text', value: w.name, placeholder: 'Name it, e.g. Chest & back', autocapitalize: 'sentences', autocomplete: 'off', maxlength: 100, 'aria-label': 'Workout name',
      oninput: (e) => {
        w.name = e.target.value;
        save();
      } }),
    list,
    h('div', { class: 'split' },
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: addExercise }, icon('plus', 20), 'Add exercise'),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => pasteList(w, draw) }, icon('list', 20), 'Paste a list')),
    h('p', { class: 'hint' }, 'Leave the weight empty for bodyweight moves. Whatever you lift at the gym is remembered for next time.'),
    h('datalist', { id: 'exercise-names' }, EXERCISES.map((e) => h('option', { value: e.name }))),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: back }, 'Done'));
}
