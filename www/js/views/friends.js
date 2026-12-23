// Friends: what the people you follow lifted, the leaderboards, and the
// people themselves.

import { avatar, h, icon, openSheet, skeleton, topbar, toast } from '../dom.js';
import { back, go, refreshIf, replace } from '../nav.js';

const refresh = () => refreshIf('friends');
import { state } from '../store.js';
import { cloud, fromKg, MAX_VIDEO_MB } from '../cloud.js';
import { signedIn } from '../sync.js';
import { ago, bigNumber, niceDate, num } from '../format.js';
import { timingKey } from '../pace.js';
import { openSignIn } from './account.js';

const STARTER_EXERCISES = ['Bench press', 'Squat', 'Deadlift', 'Overhead press'];

// Exercises worth offering in the leaderboard picker: yours first.
function myExercises() {
  const seen = new Map();
  const add = (name) => {
    const key = timingKey(name);
    if (key && !seen.has(key)) seen.set(key, name.trim());
  };
  for (const entry of state.history) for (const set of entry.sets) if (!set.timed && set.weight > 0) add(set.name);
  for (const w of state.workouts) for (const ex of w.exercises) if (!ex.timed) add(ex.name);
  STARTER_EXERCISES.forEach(add);
  return [...seen.values()];
}

// Fills `box` from a request, with a loading line and a retry on failure.
export function load(box, request, draw) {
  box.replaceChildren(skeleton());
  request()
    .then((data) => box.replaceChildren(...[draw(data)].flat(Infinity).filter(Boolean)))
    .catch((err) =>
      box.replaceChildren(
        h('p', { class: 'empty' }, err.message || 'Could not load.'),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => load(box, request, draw) }, 'Try again')));
}

// A username you can tap to open that person's profile.
export const personLink = (username, isMe = false) =>
  h('button', { class: 'person', type: 'button', onclick: () => go('profile', { username }) }, isMe ? 'You' : `@${username}`);

// One tap of respect. Fills in at once; the server catches up behind it.
function kudosButton(w) {
  let gave = w.i_gave;
  let count = w.kudos;
  const label = () => [icon('bolt', 18), count > 0 && String(count)];
  if (w.is_me) return count > 0 && h('span', { class: 'kudos on', 'aria-label': `${count} kudos` }, label());

  const btn = h('button', { class: `kudos ${gave ? 'on' : ''}`, type: 'button', 'aria-pressed': String(gave), 'aria-label': `Give kudos to @${w.username}`, onclick: async () => {
    gave = !gave;
    count += gave ? 1 : -1;
    btn.classList.toggle('on', gave);
    btn.setAttribute('aria-pressed', String(gave));
    btn.replaceChildren(...label().filter(Boolean));
    try {
      await (gave ? cloud.giveKudos(w) : cloud.takeKudos(w));
    } catch (err) {
      toast(err.message);
      refresh();
    }
  } }, label());
  return btn;
}

function feedTab() {
  const unit = state.settings.unit;
  const box = h('div', { class: 'stack' });

  const item = (w) =>
    h('div', { class: 'card feed-item' },
      h('div', { class: 'feed-head' }, avatar(w.username, 32), personLink(w.username, w.is_me), h('span', { class: 'muted' }, ago(w.started_at)), w.locked && icon('lock', 14)),
      h('div', { class: 'feed-name' }, w.name),
      h('div', { class: 'muted' }, [`${w.minutes} min`, `${w.sets} ${w.sets === 1 ? 'set' : 'sets'}`, Number(w.volume_kg) > 0 && `${bigNumber(fromKg(Number(w.volume_kg), unit))} ${unit}`].filter(Boolean).join(' · ')),
      w.top.length > 0 && h('div', { class: 'feed-top' }, w.top.map((t) => `${t.exercise} ${num(fromKg(Number(t.weight_kg), unit))} ${unit}`).join(' · ')),
      kudosButton(w));

  load(box, () => cloud.feed(), (feed) =>
    feed.length
      ? feed.map(item)
      : [
          h('p', { class: 'empty' }, 'Nothing here yet. Finish a workout, or follow a friend.'),
          h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => replace('friends', { tab: 'people' }) }, icon('users', 20), 'Find a friend'),
        ]);

  return [box];
}

// Who you follow, who follows you, and who you have shut out.
function peopleTab() {
  const box = h('div', { class: 'stack' });

  const input = h('input', { class: 'text-input', id: 'follow-username', type: 'text', placeholder: "A friend's username", autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', 'aria-label': "A friend's username" });
  const follow = async () => {
    if (!input.value.trim()) return;
    try {
      const found = await cloud.follow(input.value);
      toast(`Following @${found.username}`);
      refresh();
    } catch (err) {
      toast(err.message);
    }
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && follow());

  const act = (label, action) =>
    h('button', { class: 'btn-end', type: 'button', onclick: async () => {
      await action().catch((err) => toast(err.message));
      refresh();
    } }, label);
  const list = (title, people, button) =>
    people.length > 0 && h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, `${title} · ${people.length}`)),
      h('div', { class: 'card rows' }, people.map((p) => h('div', { class: 'row row-static' }, avatar(p.username), h('span', { class: 'row-main' }, personLink(p.username)), button(p)))));

  load(box, async () => {
    const [following, followers, blocked, referee] = await Promise.all([cloud.following(), cloud.followers(), cloud.blocked(), cloud.isReferee()]);
    return { following, followers, blocked, referee };
  }, ({ following, followers, blocked, referee }) => [
    referee && h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => go('referee') }, icon('trophy', 20), 'Referee the proof videos'),
    list('Following', following, (p) => act('Unfollow', () => cloud.unfollow(p.id))),
    list('Followers', followers, (p) => (p.i_follow ? h('span', { class: 'muted small' }, 'Following') : act('Follow back', () => cloud.followById(p.id)))),
    list('Blocked', blocked, (p) => act('Unblock', () => cloud.unblock(p.id))),
    following.length + followers.length === 0 && h('p', { class: 'empty' }, 'Nobody yet. Swap usernames with a gym friend.'),
  ]);

  return [
    h('div', { class: 'inline-form' }, input, h('button', { class: 'btn btn-quiet', type: 'button', onclick: follow }, 'Follow')),
    h('p', { class: 'hint' }, 'Your username is ', personLink(state.account.username), '.'),
    box,
  ];
}

// A sheet that plays one proof video. `getUrl` fetches a short-lived link;
// `extra(close)` adds buttons under the player.
export function videoSheet({ title, subtitle, getUrl, extra }) {
  openSheet((close) => {
    const stage = h('div', { class: 'proof-stage' }, h('p', { class: 'muted' }, 'Loading…'));
    getUrl()
      .then((url) => stage.replaceChildren(h('video', { class: 'proof-video', src: url, controls: true, playsinline: true, autoplay: true, 'aria-label': 'Proof video' })))
      .catch((err) => stage.replaceChildren(h('p', { class: 'muted' }, err.message)));
    return [
      h('h2', {}, title),
      subtitle && h('p', { class: 'muted' }, subtitle),
      stage,
      extra?.(close),
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: close }, 'Close'),
    ];
  });
}

// Watch someone's proof video (and say so if it does not show the lift).
function watchProof(row, exercise, unit) {
  videoSheet({
    title: `${row.is_me ? 'Your' : `@${row.username}'s`} ${exercise}`,
    subtitle: `${num(fromKg(Number(row.weight_kg), unit))} ${unit} × ${num(row.reps)}`,
    getUrl: () => cloud.proofUrl(row.proof_id),
    extra: (close) => !row.is_me && h('button', { class: 'btn btn-text', type: 'button', onclick: async () => {
      try {
        await cloud.reportProof(row.proof_id);
        toast('Thanks. We will take a look.');
        close();
      } catch (err) {
        toast(err.message);
      }
    } }, 'This does not show that lift'),
  });
}

function boardsTab({ exercise, everyone }) {
  const unit = state.settings.unit;
  const options = myExercises();
  const chosen = exercise || options[0];
  const box = h('div', { class: 'stack' });
  const shown = (kg) => `${num(fromKg(Number(kg), unit))} ${unit}`;

  const picker = h('select', { class: 'text-input', id: 'board-exercise', 'aria-label': 'Exercise', onchange: (e) => replace('friends', { tab: 'boards', exercise: e.target.value, everyone }) },
    options.map((name) => h('option', { value: name, selected: name === chosen }, name)));

  const scope = (label, value) =>
    h('button', { class: `seg ${!!everyone === value ? 'on' : ''}`, type: 'button', 'aria-pressed': String(!!everyone === value), onclick: () => replace('friends', { tab: 'boards', exercise: chosen, everyone: value }) }, label);

  // Your big lift is not on the board yet: offer to attach the video.
  const waitingCard = (lift, line) => {
    const file = h('input', { type: 'file', accept: 'video/*', hidden: true, id: 'proof-file', 'aria-label': 'Video of the lift' });
    const add = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => file.click() }, icon('play', 20), 'Add a video');
    file.addEventListener('change', async () => {
      const video = file.files?.[0];
      if (!video) return;
      add.disabled = true;
      add.replaceChildren('Uploading…');
      try {
        await cloud.addProof(chosen, Number(lift.weight_kg), video);
        toast('Video added. Your lift counts.');
        refresh();
      } catch (err) {
        toast(err.message);
        add.disabled = false;
        add.replaceChildren(icon('play', 20), 'Add a video');
      }
    });
    return h('div', { class: 'card stack proof-card' },
      h('strong', {}, `Your ${shown(lift.weight_kg)} × ${num(lift.reps)} needs a video to count here`),
      h('p', { class: 'muted' }, `On the everyone board, ${chosen} lifts of ${shown(line)} or more need a video of the lift. Keep it short: just the set, under ${MAX_VIDEO_MB} MB. Among friends it already counts.`),
      add, file);
  };

  load(box, async () => ({ rows: await cloud.leaderboard(chosen, !everyone), line: await cloud.proofLine(chosen) }), ({ rows, line }) => {
    const ranked = rows.filter((r) => r.counts);
    const waiting = rows.find((r) => !r.counts);
    return [
      waiting && waitingCard(waiting, line),
      ranked.length
        ? h('div', { class: 'card rows' },
            ranked.map((r, i) =>
              h('div', { class: `row row-static board-row ${r.is_me ? 'me' : ''}` },
                h('span', { class: `rank ${i < 3 ? 'podium' : ''}` }, i + 1),
                avatar(r.username, 32),
                h('span', { class: 'row-main' }, personLink(r.username, r.is_me), h('small', {}, niceDate(r.achieved_at))),
                h('span', { class: 'board-lift' }, shown(r.weight_kg), h('small', {}, ` × ${num(r.reps)}`)),
                r.proof_id && h('button', { class: 'round proof-play', type: 'button', 'aria-label': `Watch ${r.is_me ? 'your' : `@${r.username}'s`} video`, onclick: () => watchProof(r, chosen, unit) }, icon('play', 18)))))
        : h('p', { class: 'empty' }, `Nobody has logged ${chosen} with a weight yet. Be the first.`),
      h('p', { class: 'hint' }, everyone
        ? `Ranked by the heaviest set each person has logged. Lifts of ${shown(line)} or more need a video to count.`
        : 'Ranked by the heaviest set each person has logged. Among friends, every lift counts.'),
    ];
  });

  return [
    picker,
    h('div', { class: 'segs segs-wide' }, scope('Friends', false), scope('Everyone', true)),
    box,
  ];
}

export function friendsView(params) {
  if (!signedIn()) {
    return h('div', { class: 'screen' },
      topbar('Friends', back),
      h('div', { class: 'card stack' },
        h('div', { class: 'sheet-icon' }, icon('users', 28)),
        h('h2', { class: 'card-title' }, 'Lift with your friends'),
        h('p', { class: 'muted' }, 'See what they did, not just how long they were there, and find out who really has the biggest squat.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
          await openSignIn();
          refresh();
        } }, 'Sign in')));
  }

  const tab = ['boards', 'people'].includes(params.tab) ? params.tab : 'feed';
  const tabBtn = (id, label, iconName) =>
    h('button', { class: `seg ${tab === id ? 'on' : ''}`, type: 'button', 'aria-pressed': String(tab === id), onclick: () => replace('friends', { tab: id }) }, icon(iconName, 18), label);

  return h('div', { class: 'screen' },
    topbar('Friends', back),
    h('div', { class: 'segs segs-wide' }, tabBtn('feed', 'Feed', 'bolt'), tabBtn('boards', 'Boards', 'trophy'), tabBtn('people', 'People', 'users')),
    tab === 'feed' ? feedTab() : tab === 'boards' ? boardsTab(params) : peopleTab());
}
