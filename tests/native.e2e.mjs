// The installed-app behaviour, tested in a browser with a stand-in for the
// phone: a fake window.Capacitor that records what the app asks of it.
// (The real thing is android/app/src/main/java/.../GymTimePlugin.java.)

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '../tools/playwright.mjs';

process.env.PORT = process.env.PORT || '5197';
const { server } = await import('../tools/serve.mjs');
const URL_ = `http://localhost:${process.env.PORT}/`;
const SHOTS = process.env.SHOTS;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: SHOTS ? 2 : 1,
  hasTouch: true,
  isMobile: true,
  serviceWorkers: 'block',
  colorScheme: 'dark',
});

// The pretend phone. Survives reloads through sessionStorage.
await context.addInitScript(() => {
  const load = () => JSON.parse(sessionStorage.getItem('fakePhone') || 'null') || { pinned: false, playing: true, calls: [], authOk: true, track: 0 };
  const phone = load();
  const keep = () => sessionStorage.setItem('fakePhone', JSON.stringify(phone));
  const tracks = [['Eye of the Tiger', 'Survivor'], ['Lose Yourself', 'Eminem']];
  window.fakePhone = phone;
  window.fakePhoneSet = (patch) => (Object.assign(phone, patch), keep());
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    nativePromise: async (plugin, method, options) => {
      if (plugin === 'LocalNotifications') {
        if (method === 'getPending') return { notifications: phone.reminders || [] };
        if (method === 'cancel') phone.reminders = [];
        if (method === 'schedule') {
          if (phone.notificationsBlocked) throw new Error('Notifications denied');
          phone.reminders = options.notifications;
        }
        keep();
        return {};
      }
      if (method !== 'status') phone.calls.push(method + (options?.action ? `:${options.action}` : ''));
      if (method === 'pin') setTimeout(() => ((phone.pinned = true), keep()), 300); // the user taps "Got it"
      if (method === 'unpin') phone.pinned = false;
      if (method === 'media' && options.action === 'toggle') phone.playing = !phone.playing;
      if (method === 'media' && options.action === 'next') phone.track = (phone.track + 1) % tracks.length;
      keep();
      if (method === 'authenticate') return { ok: phone.authOk };
      if (method === 'status') {
        return { pinned: phone.pinned, canAuthenticate: true, playing: phone.playing, nowPlayingAccess: true, title: tracks[phone.track][0], artist: tracks[phone.track][1] };
      }
      return {};
    },
  };
});

const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const shot = async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` }));
const tap = (text) => page.getByRole('button', { name: text, exact: true }).click();
const sees = (text) => page.getByText(text).first().waitFor();
// If today's workout is already done, the app offers the list instead of a preview.
const pickIfAsked = async () => {
  await page.getByText(/Pick a workout|Do something else/).first().waitFor();
  if (await page.getByText('Pick a workout').count()) await page.locator('.choice', { hasText: 'Full body' }).click();
};
const step = async (name, fn) => {
  await fn();
  console.log('ok -', name);
};
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('gymtime:v1')));
const phone = () => page.evaluate(() => window.fakePhone);
const hold = async () => {
  const lock = page.getByRole('button', { name: /Hold for 5 seconds/ });
  await lock.dispatchEvent('pointerdown');
  await sees('Are you sure you want to disturb your valuable gym time?');
};

await page.goto(URL_);
await page.getByText('Give me a plan').click();
await page.getByText('Full body').first().click();
await tap('Use this plan');
await sees('Is it gym time?');
await tap('Yes');

await step('reminders: the phone asks on planned days, at the chosen time', async () => {
  await page.goBack();
  await page.getByText('Settings', { exact: true }).click();
  await page.evaluate(() => window.fakePhoneSet({ notificationsBlocked: true }));
  await page.getByRole('switch', { name: 'Ask me on gym days' }).click();
  await sees('Notifications are switched off for Gym Time');
  assert.equal((await data()).settings.reminders, false);

  await page.evaluate(() => window.fakePhoneSet({ notificationsBlocked: false }));
  await page.getByRole('switch', { name: 'Ask me on gym days' }).click();
  await page.getByLabel('Reminder time').waitFor();
  await page.waitForFunction(() => window.fakePhone.reminders?.length === 3);
  let reminders = (await phone()).reminders;
  // Full body three times a week lands on Mon, Wed, Fri; the plugin counts Sunday as 1.
  assert.deepEqual(reminders.map((r) => [r.schedule.on.weekday, r.schedule.on.hour, r.schedule.on.minute, r.isExactNotification]), [[2, 18, 0, false], [4, 18, 0, false], [6, 18, 0, false]]);
  assert.equal(reminders[0].title, 'Is it gym time?');
  assert.equal(reminders[0].body, 'Full body is on your plan today.');

  await page.getByLabel('Reminder time').fill('06:30');
  await page.waitForFunction(() => window.fakePhone.reminders?.[0]?.schedule.on.hour === 6);
  reminders = (await phone()).reminders;
  assert.deepEqual([reminders.length, reminders[0].schedule.on.minute], [3, 30]);
  await page.waitForTimeout(300);
  await shot('n0-reminders');
  await page.goBack();
  await tap('Yes');
});

await step('locked mode sets up with the phone\'s own unlock, no PIN to invent', async () => {
  await page.getByRole('switch', { name: 'Locked mode' }).click();
  await sees('your phone is pinned to Gym Time');
  await sees('Check the back door is closed');
  await page.waitForTimeout(350);
  await shot('n1-lock-setup');
  await tap('Turn on locked mode');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).settings.lockAuth?.type === 'device');
});

await step('"start my music" opens the music app', async () => {
  await tap('Start my music first');
  assert.ok((await phone()).calls.includes('openMusicApp'));
});

await step('GO pins the phone and keeps the screen on', async () => {
  await tap('GO');
  await sees('Tap when done');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).session.pinned === true);
  const p = await phone();
  assert.ok(p.calls.includes('pin') && p.calls.includes('keepAwake'));
  assert.equal(p.pinned, true);
  assert.equal(await page.locator('.pin-banner').isVisible(), false);
});

await step('music: song title, pause, next', async () => {
  await sees('Eye of the Tiger · Survivor');
  await page.waitForTimeout(300);
  await shot('n2-workout-music');
  await tap('Play or pause');
  await tap('Next song');
  await sees('Lose Yourself · Eminem');
  const p = await phone();
  assert.equal(p.playing, false);
  assert.ok(p.calls.includes('media:toggle') && p.calls.includes('media:next'));
});

await step('a failed fingerprint keeps the phone pinned', async () => {
  await page.evaluate(() => window.fakePhoneSet({ authOk: false }));
  await hold();
  await tap('Unlock anyway');
  await sees('Still locked');
  assert.equal((await phone()).pinned, true);
  assert.equal((await data()).session.locked, true);
  await tap('Back to my workout');
});

await step('reopening the app mid-workout pins it again', async () => {
  await page.evaluate(() => window.fakePhoneSet({ pinned: false, calls: [] })); // Android drops the pin when the app closes
  await page.goto(URL_);
  await sees('Tap when done');
  await page.waitForFunction(() => window.fakePhone.pinned === true);
  assert.ok((await phone()).calls.includes('pin'));
});

await step('hold 5 seconds + fingerprint unpins the phone', async () => {
  await page.evaluate(() => window.fakePhoneSet({ authOk: true }));
  await hold();
  await tap('Unlock anyway');
  await page.getByRole('button', { name: 'End', exact: true }).waitFor();
  const p = await phone();
  assert.ok(p.calls.includes('authenticate') && p.calls.includes('unpin'));
  assert.equal(p.pinned, false);
  assert.equal((await data()).session.locked, false);
  await tap('End');
  await tap('End workout');
});

await step('unpinning with Android\'s own gesture is noticed', async () => {
  await tap('Yes');
  await pickIfAsked();
  await tap('GO');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).session?.pinned === true);
  await page.evaluate(() => window.fakePhoneSet({ pinned: false }));
  await sees('Phone unpinned. Locked mode is off.');
  assert.equal((await data()).session.locked, false);
  await tap('End');
  await tap('End workout');
});

await step('a finished locked workout stays pinned through the summary, until Finish', async () => {
  await tap('Yes');
  await pickIfAsked();
  await tap('GO');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).session?.pinned === true);
  await page.locator('.workout:not(.busy) .do').click();
  await page.locator('.workout:not(.busy)').waitFor();
  for (let i = 0; i < 6; i++) {
    await tap('Skip');
    await tap('Skip it');
  }
  await sees('Good work.');
  await sees('Finish unpins your phone.');
  assert.equal((await phone()).pinned, true, 'still pinned on the summary screen');
  await tap('Finish');
  await page.waitForFunction(() => window.fakePhone.pinned === false);
  await sees('Is it gym time?');
});

await step('saying "No thanks" to the pin shows a way to pin later', async () => {
  await page.evaluate(() => {
    const real = window.Capacitor.nativePromise;
    window.Capacitor.nativePromise = async (plugin, method, options) => (method === 'pin' ? {} : real(plugin, method, options));
  });
  await tap('Yes');
  await pickIfAsked();
  await tap('GO');
  await sees('Not pinned yet. Tap to pin your phone.');
  await shot('n3-not-pinned');
});

await browser.close();
server.close();
assert.deepEqual(errors, [], 'no errors in the browser console');
console.log('\nAll good.');
