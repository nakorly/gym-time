// Keeps a signed-in user's account up to date, quietly, in the background.
//
// Two things get copied: each finished workout (so friends and leaderboards
// can see it) and a private backup of everything on the phone. Nothing here
// ever blocks the app: with no signal it simply tries again later.

import { state, save, snapshot, applySnapshot } from './store.js';
import { cloud, cloudEnabled, toKg } from './cloud.js';
import { clips } from './clips.js';
import { exerciseKey } from './progress.js';

const DEFAULT_PROOF_LINE_KG = 200; // same default as proof_line() in backend/schema.sql
const DAY = 86_400_000;

// Is this lift heavy enough that it needs a video to count on the everyone
// board? Answered from the copy of the proof lines kept on the phone.
export function needsProof(name, weight, unit = state.settings.unit) {
  if (!(weight > 0)) return false;
  const line = state.proofLines?.[exerciseKey(name)] ?? DEFAULT_PROOF_LINE_KG;
  return toKg(weight, unit) >= line;
}

// Videos filmed during workouts: attach each to its lift, then free the space.
async function attachClips() {
  for (const entry of state.history) {
    if (!entry.synced) continue;
    for (const set of entry.sets) {
      if (!set.clip) continue;
      const blob = await clips.get(set.clip);
      if (blob && needsProof(set.name, set.weight, entry.unit ?? state.settings.unit)) {
        const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
        try {
          await cloud.addProof(set.name, toKg(set.weight, entry.unit ?? state.settings.unit), new File([blob], `lift.${extension}`, { type: blob.type }));
          set.proven = true;
        } catch (err) {
          if (/connection/i.test(err.message)) throw err; // no signal: keep the video and try again later
        }
      }
      await clips.remove(set.clip);
      delete set.clip;
      save({ quiet: true });
    }
  }
}

export const signedIn = () => cloudEnabled() && !!state.account?.username;

let running = null;

const sameMoment = (a, b) => !!a && !!b && Date.parse(a) === Date.parse(b);
const offline = (err) => /connection/i.test(err?.message || '');

async function sync() {
  try {
    // Workouts deleted on the phone come off the account (and so off feeds and leaderboards).
    while (state.removedWorkouts?.length) {
      await cloud.removeWorkout(state.removedWorkouts[0]);
      state.removedWorkouts.shift();
      save({ quiet: true });
    }
    // Oldest first, so the feed fills in the order things happened.
    for (const entry of [...state.history].reverse()) {
      if (entry.synced || entry.syncFailed) continue;
      try {
        await cloud.saveWorkout(entry, entry.unit ?? state.settings.unit);
        entry.synced = true;
      } catch (err) {
        if (offline(err)) throw err;
        entry.syncFailed = true; // the server will never take this one; do not let it block the rest
      }
      save({ quiet: true });
    }
    if (Date.now() - state.proofLinesAt > DAY) {
      state.proofLines = await cloud.proofLines();
      state.proofLinesAt = Date.now();
      save({ quiet: true });
    }
    await attachClips();
    if (!state.restorePending && state.changedAt > state.backedUpAt) {
      // Another phone on this account saved since we last looked: do not
      // write over it. Ask which copy to keep the next time the app is opened.
      const remote = await cloud.backupStamp();
      if (remote && !sameMoment(remote, state.backupStamp)) {
        state.restorePending = true;
        save({ quiet: true });
        return 'ok';
      }
      const upTo = state.changedAt;
      state.backupStamp = await cloud.saveBackup(snapshot());
      state.backedUpAt = upTo;
      state.backedUpFor = state.account.email;
      save({ quiet: true });
    }
    return 'ok';
  } catch {
    return 'failed';
  }
}

// Resolves 'ok', 'failed' or 'skipped'. Safe to call as often as you like:
// calls made while a sync is under way wait for it, then run once more so
// nothing that changed in the meantime is missed.
export function syncNow() {
  if (!signedIn()) return Promise.resolve('skipped');
  const run = (running ?? Promise.resolve()).then(sync);
  running = run;
  run.then(() => {
    if (running === run) running = null;
  });
  return run;
}

// After signing in: if the account already holds a copy, should it replace
// what is on this phone? `ask` is only called when both sides have something.
// `ask(savedAt)` resolves true (use the account's copy), false (keep this
// phone's) or null (not decided: ask again next time).
// Resolves 'nothing', 'restored', 'kept' or 'pending'.
export async function restoreIfNeeded(ask) {
  state.restorePending = true; // until a choice is made, nothing is written over the account's copy
  save({ quiet: true });
  const remote = await cloud.loadBackup();
  const settle = (outcome) => {
    state.restorePending = false;
    state.backupStamp = remote?.updated_at ?? null;
    save({ quiet: true });
    return outcome;
  };
  if (!remote?.data) return settle('nothing');
  const phoneIsEmpty = state.workouts.length === 0 && state.history.length === 0;
  // Everything on this phone is already in this very account (e.g. signing
  // back in after signing out) and no other phone has saved since.
  const nothingNewHere = state.backedUpFor === state.account?.email && state.changedAt <= state.backedUpAt;
  const choice = phoneIsEmpty || nothingNewHere ? true : await ask(remote.updated_at);
  if (choice == null) return 'pending';
  if (choice) {
    applySnapshot(remote.data);
    return settle('restored');
  }
  state.changedAt = Date.now(); // this phone wins: send it up
  return settle('kept');
}

// Sync when the app starts, comes back online, or is put away.
export function watchSync() {
  if (!cloudEnabled()) return;
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') syncNow();
  });
  syncNow();
}
