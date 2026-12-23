// Entry point: wire the screens together and start.

import { registerViews, start } from './nav.js';
import { state, applyTheme, setStorageTroubleHandler } from './store.js';
import { toast } from './dom.js';
import { settleRestore } from './views/account.js';
import { syncNow } from './sync.js';
import { engageLock, keepAwake, releaseLock, settleAway, watchPresence } from './lock.js';
import { isNative, native, nativePlatform } from './native.js';
import { currentStep } from './session.js';
import { watchInstall } from './install.js';
import { homeView } from './views/home.js';
import { planView } from './views/plan.js';
import { editView } from './views/edit.js';
import { arrangeView } from './views/arrange.js';
import { presetsView } from './views/presets.js';
import { gymView, pickView } from './views/gym.js';
import { workoutView } from './views/workout.js';
import { doneView, historyView } from './views/done.js';
import { settingsView } from './views/settings.js';
import { showWelcomeBack } from './views/lockui.js';
import { friendsView } from './views/friends.js';
import { profileView, refereeView } from './views/profile.js';
import { watchSync } from './sync.js';
import { watchReminders } from './reminders.js';

applyTheme();

registerViews({
  home: homeView,
  plan: planView,
  edit: editView,
  arrange: arrangeView,
  presets: presetsView,
  gym: gymView,
  pick: pickView,
  workout: workoutView,
  done: doneView,
  history: historyView,
  settings: settingsView,
  friends: friendsView,
  profile: profileView,
  referee: refereeView,
});

// Android drops the pin whenever the app is closed, so a locked workout that
// is being reopened starts unpinned and asks for the pin again below.
if (state.session) state.session.pinned = false;

watchInstall();
watchPresence(showWelcomeBack);
watchSync();
watchReminders();
start();
setStorageTroubleHandler(() => toast('This phone is out of storage for Gym Time. New changes may not be saved.'));
// A choice between the account's copy and this phone's is still open.
if (state.account && state.restorePending && !state.session) settleRestore().then(() => syncNow());

// On iPhone the block on other apps outlives the app. If there is no locked
// workout to go with it (the app was closed at the wrong moment, or its data
// was cleared), lift it, or the phone would stay blocked.
if (nativePlatform() === 'ios' && !state.session?.locked) releaseLock();
// Android can likewise come back still pinned with nothing to pin it for.
if (nativePlatform() === 'android' && !state.session) native.status().then((st) => st?.pinned && releaseLock());

// Reopened in the middle of a workout: carry on where it stopped.
if (state.session) {
  keepAwake();
  // The pin does not survive the app being closed, so ask for it again, but
  // only if there is still a set to do (otherwise the workout is about to end).
  if (state.session.locked && isNative() && currentStep(state.session)) engageLock();
  const away = settleAway();
  if (away) showWelcomeBack(away);
}

// When the keyboard slides up over a field, bring the field back into view.
document.addEventListener('focusin', (e) => {
  if (e.target.matches?.('input:not([type=file]), textarea, select')) {
    setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  }
});

// Offline support for the web version. Only where service workers are allowed
// (https or localhost). The installed app carries its own files and needs none.
if (!isNative() && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
