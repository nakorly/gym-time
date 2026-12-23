// One person: who they are to you, their best lifts, what they did lately.
// And the referee's desk, for accounts allowed to judge proof videos.

import { avatar, h, icon, topbar, toast, chooseSheet } from '../dom.js';
import { back, refreshIf } from '../nav.js';
import { state } from '../store.js';
import { cloud, fromKg } from '../cloud.js';
import { signedIn } from '../sync.js';
import { niceDate, num } from '../format.js';
import { load, videoSheet } from './friends.js';

export function profileView({ username }) {
  if (!signedIn()) return h('div', { class: 'screen' }, topbar('Profile', back));
  const unit = state.settings.unit;
  const box = h('div', { class: 'stack' });
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const run = (action, done) => async () => {
    try {
      await action();
      if (done) toast(done);
    } catch (err) {
      toast(err.message);
    }
    refreshIf('profile');
  };

  load(box, () => cloud.profilePage(username), (p) => {
    if (!p) return h('p', { class: 'empty' }, `There is nobody called @${username}.`);

    const block = async () => {
      const yes = await chooseSheet({
        title: `Block @${p.username}?`,
        body: 'They can no longer follow you or see your workouts, and you will not see each other on leaderboards. They are not told.',
        options: [{ label: 'Block', value: true, kind: 'btn-danger' }, { label: 'Cancel', value: false }],
      });
      if (yes) await run(() => cloud.block(p.id), `Blocked @${p.username}`)();
    };

    return [
      h('div', { class: 'card stack' },
        h('div', { class: 'profile-head' }, avatar(p.username, 64), h('div', { class: `profile-name ${p.username.length > 10 ? 'long' : ''}` }, `@${p.username}`)),
        h('div', { class: 'muted' }, [plural(p.followers, 'follower'), `${p.following} following`, p.workouts != null && plural(p.workouts, 'workout')].filter(Boolean).join(' · ')),
        !p.is_me && p.follows_me && h('span', { class: 'tag' }, 'Follows you'),
        !p.is_me && !p.i_blocked && (p.i_follow
          ? h('button', { class: 'btn btn-quiet', type: 'button', onclick: run(() => cloud.unfollow(p.id)) }, 'Unfollow')
          : h('button', { class: 'btn btn-primary', type: 'button', onclick: run(() => cloud.followById(p.id), `Following @${p.username}`) }, p.follows_me ? 'Follow back' : 'Follow'))),

      p.i_blocked && h('p', { class: 'empty' }, 'You blocked this person.'),
      !p.visible && !p.i_blocked && h('p', { class: 'empty' }, p.i_follow ? 'They are not sharing their workouts right now.' : 'Follow them to see their workouts, if they share them.'),

      p.visible && h('section', {},
        h('div', { class: 'section-head' }, h('h2', {}, 'Best lifts')),
        p.bests.length
          ? h('div', { class: 'card rows' }, p.bests.slice(0, 12).map((b) =>
              h('div', { class: 'row row-static' },
                h('span', { class: 'row-main' }, b.exercise),
                b.verified && h('span', { class: 'verified', title: 'Backed by a video' }, icon('play', 14)),
                h('span', { class: 'board-lift' }, `${num(fromKg(Number(b.weight_kg), unit))} ${unit}`, h('small', {}, ` × ${num(b.reps)}`)))))
          : h('p', { class: 'hint' }, 'No weighted lifts logged yet.')),

      p.visible && p.recent.length > 0 && h('section', {},
        h('div', { class: 'section-head' }, h('h2', {}, 'Lately')),
        h('div', { class: 'card rows' }, p.recent.map((w) =>
          h('div', { class: 'row row-static' },
            h('span', { class: 'row-main' }, h('strong', {}, w.name), h('small', {}, `${niceDate(w.started_at)} · ${w.minutes} min · ${plural(w.sets, 'set')}`)),
            w.locked && icon('lock', 16))))),

      !p.is_me && (p.i_blocked
        ? h('button', { class: 'btn btn-text', type: 'button', onclick: run(() => cloud.unblock(p.id), `Unblocked @${p.username}`) }, 'Unblock')
        : h('button', { class: 'btn btn-text danger-text', type: 'button', onclick: block }, `Block @${p.username}`)),
    ];
  });

  return h('div', { class: 'screen' }, topbar('Profile', back), box);
}

// The referee's desk: every proof video still waiting for a verdict.
export function refereeView() {
  const unit = state.settings.unit;
  const box = h('div', { class: 'stack' });

  const judge = (row, verdict) => async () => {
    try {
      await cloud.reviewProof(row.proof_id, verdict);
      toast(verdict === 'approved' ? 'Approved' : 'Rejected. That lift no longer counts.');
    } catch (err) {
      toast(err.message);
    }
    refreshIf('referee');
  };

  load(box, () => cloud.reviewQueue(), (queue) =>
    queue.length
      ? queue.map((row) =>
          h('div', { class: 'card stack' },
            h('div', {},
              h('strong', {}, `@${row.username} · ${row.exercise} ${num(fromKg(Number(row.weight_kg), unit))} ${unit}`),
              h('div', { class: row.reports > 0 ? 'warn' : 'muted' }, row.reports > 0 ? `Reported ${row.reports === 1 ? 'once' : `${row.reports} times`}` : `Uploaded ${niceDate(row.created_at).toLowerCase()}, no reports`)),
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => videoSheet({ title: `@${row.username}'s ${row.exercise}`, subtitle: `${num(fromKg(Number(row.weight_kg), unit))} ${unit}`, getUrl: () => cloud.videoUrl(row.video_path) }) }, icon('play', 20), 'Watch'),
            h('div', { class: 'split' },
              h('button', { class: 'btn btn-primary', type: 'button', onclick: judge(row, 'approved') }, 'Approve'),
              h('button', { class: 'btn btn-danger', type: 'button', onclick: judge(row, 'rejected') }, 'Reject'))))
      : h('p', { class: 'empty' }, 'No videos waiting. Reported ones show up here first.'));

  return h('div', { class: 'screen' },
    topbar('Referee', back),
    h('p', { class: 'muted' }, 'A video counts as soon as it is uploaded. Reject one and that lift drops off the everyone board straight away.'),
    box);
}
