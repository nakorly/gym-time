// Settings: units, locked mode, install, backup, and what is coming next.

import { h, icon, toggle, topbar, toast, chooseSheet } from '../dom.js';
import { back, goHome, refresh, replace } from '../nav.js';
import { state, save, applyTheme, exportData, importData, resetAll, switchUnit } from '../store.js';
import { openLockSetup, openRealLockGuide } from './lockui.js';
import { androidAppCard, installer } from '../install.js';
import { isNative, native, nativePlatform } from '../native.js';
import { cloud, cloudEnabled } from '../cloud.js';
import { accountSection } from './account.js';
import { scheduleReminders } from '../reminders.js';

const COMING = [
  ...(cloudEnabled()
    ? []
    : [
        ['Accounts and cloud backup', 'Sign in and keep your workouts across phones.'],
        ['Friends feed', 'What you and your friends lifted, not just how long you were there.'],
        ['Leaderboards', 'Per exercise, among friends or everyone.'],
      ]),
  ['Strict mode', 'Timed sets and rests, for when you want to be pushed.'],
  ['Pick a playlist in the app', 'Choose what to play without leaving Gym Time (Spotify).'],
  ['iPhone app', 'The same app, built for iOS.'],
];

export function settingsView() {
  const st = state.settings;

  const unitBtn = (u) => h('button', { class: `seg ${st.unit === u ? 'on' : ''}`, type: 'button', 'aria-pressed': String(st.unit === u), onclick: () => {
    switchUnit(u); // converts stored weights too
    refresh();
  } }, u);

  const themeBtn = (value, label) => h('button', { class: `seg ${(st.theme || 'system') === value ? 'on' : ''}`, type: 'button', 'aria-pressed': String((st.theme || 'system') === value), onclick: () => {
    st.theme = value;
    save();
    applyTheme();
    refresh();
  } }, label);

  const lockSwitch = toggle(st.lockMode, async () => {
    if (!st.lockMode && !st.lockAuth && !(await openLockSetup())) return;
    st.lockMode = !st.lockMode;
    save();
    refresh();
  }, 'Locked mode');

  const backupName = `gym-time-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const backup = () => {
    if (isNative()) return void native.shareFile(backupName, exportData());
    const url = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }));
    h('a', { href: url, download: backupName }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const yes = await chooseSheet({
      title: 'Replace everything with this backup?',
      body: 'Your workouts, plan and history on this phone are replaced by what is in the file.',
      options: [{ label: 'Replace', value: true, kind: 'btn-danger' }, { label: 'Cancel', value: false }],
    });
    e.target.value = '';
    if (!yes) return;
    try {
      importData(await file.text());
      toast('Backup restored');
      refresh();
    } catch (err) {
      toast(err.message || 'Could not read that file');
    }
  } });

  const erase = async () => {
    const yes = await chooseSheet({
      title: 'Erase everything?',
      body: 'Workouts, plan and history are removed from this phone. This cannot be undone.',
      options: [{ label: 'Erase everything', value: true, kind: 'btn-danger' }, { label: 'Cancel', value: false }],
    });
    if (!yes) return;
    if (state.account) await cloud.signOut().catch(() => {});
    resetAll();
    goHome();
  };

  const install = installer();
  const fullApp = androidAppCard();

  return h('div', { class: 'screen' },
    topbar('Settings', back),

    cloudEnabled() && accountSection(),

    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Weights')),
      h('div', { class: 'card setting' }, h('span', {}, 'Units'), h('div', { class: 'segs' }, unitBtn('kg'), unitBtn('lb')))),

    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Appearance')),
      h('div', { class: 'card setting' }, h('span', {}, 'Theme'), h('div', { class: 'segs' }, themeBtn('system', 'Auto'), themeBtn('light', 'Light'), themeBtn('dark', 'Dark')))),

    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Locked mode')),
      h('div', { class: 'card rows' },
        h('div', { class: 'row row-static' }, h('span', { class: 'row-main' }, h('strong', {}, 'Lock me in by default'), h('small', {}, 'You can still switch it per workout.')), lockSwitch),
        st.lockAuth && h('button', { class: 'row', type: 'button', onclick: async () => {
          await openLockSetup();
          refresh();
        } }, h('span', { class: 'row-main' }, h('strong', {}, 'Unlock with'), h('small', {}, st.lockAuth.type === 'pin' ? 'A 4-digit PIN' : 'Fingerprint, face or phone code')), icon('chevron', 18)),
        nativePlatform() === 'ios'
          ? null
          : isNative()
          ? h('button', { class: 'row', type: 'button', onclick: openRealLockGuide }, h('span', { class: 'row-main' }, h('strong', {}, 'Close the back door'), h('small', {}, 'Make Android ask for your PIN before it unpins.')), icon('chevron', 18))
          : h('button', { class: 'row', type: 'button', onclick: openRealLockGuide }, h('span', { class: 'row-main' }, h('strong', {}, 'Make it a real lock'), h('small', {}, 'Block every other app with your phone’s own pin feature.')), icon('chevron', 18)))),

    isNative() && h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Reminders')),
      h('div', { class: 'card rows' },
        h('div', { class: 'row row-static' },
          h('span', { class: 'row-main' }, h('strong', {}, 'Ask me on gym days'), h('small', {}, 'Your phone asks “Is it gym time?” on days with a workout planned.')),
          toggle(st.reminders, async () => {
            st.reminders = !st.reminders;
            save();
            if ((await scheduleReminders()) === 'denied') {
              st.reminders = false;
              save();
              toast('Notifications are switched off for Gym Time in your phone’s settings.');
            }
            refresh();
          }, 'Ask me on gym days')),
        st.reminders && h('label', { class: 'row row-static' },
          h('span', { class: 'row-main' }, h('strong', {}, 'At')),
          h('input', { class: 'time-input', id: 'reminder-time', type: 'time', value: st.reminderTime, 'aria-label': 'Reminder time', onchange: (e) => {
            if (!e.target.value) return;
            st.reminderTime = e.target.value;
            save();
            scheduleReminders();
          } })))),

    nativePlatform() === 'android' && h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Music')),
      h('p', { class: 'hint' }, 'Play, pause and skip work with any music app, right on the workout screen.'),
      h('div', { class: 'card rows' },
        h('button', { class: 'row', type: 'button', onclick: () => native.openNowPlayingSettings() }, h('span', { class: 'row-main' }, h('strong', {}, 'Show the song title'), h('small', { id: 'now-playing-state' }, 'Optional. Android calls this “notification access”; Gym Time only uses it to see what is playing.')), icon('chevron', 18))),
      h('p', { class: 'hint' }, 'Is Gym Time greyed out on that screen? Android does that to apps installed from a file. Open the phone’s Settings → Apps → Gym Time → the ⋮ menu → Allow restricted settings, then try again.')),

    (install || fullApp) && h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Install')),
      fullApp, install),

    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Your data')),
      h('p', { class: 'hint' }, state.account ? 'Stored on this phone and backed up to your account.' : 'Everything is stored on this phone only.'),
      h('div', { class: 'split' },
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: backup }, 'Save a backup'),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => fileInput.click() }, 'Restore')),
      fileInput,
      h('button', { class: 'btn btn-text danger-text', type: 'button', onclick: erase }, 'Erase everything')),

    h('section', {},
      h('div', { class: 'section-head' }, h('h2', {}, 'Coming soon')),
      h('div', { class: 'card rows' },
        COMING.map(([title, text]) => h('div', { class: 'row row-static' }, h('span', { class: 'row-main' }, h('strong', {}, title), h('small', {}, text)))))),

    h('a', { class: 'hint center', href: 'privacy.html', target: '_blank', rel: 'noopener' }, 'Privacy'),
    h('p', { class: 'hint center' }, 'Gym Time 0.8'));
}
