// Walks through the whole app in a phone-sized browser.
// Needs Playwright: npm run test:e2e   (set SHOTS=some/folder to keep screenshots)

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '../tools/playwright.mjs';

process.env.PORT = process.env.PORT || '5199';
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
  colorScheme: process.env.SCHEME === 'light' ? 'light' : 'dark',
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const shot = async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` }));
const tap = (text, opts) => page.getByRole('button', { name: text, exact: true, ...opts }).click();
const sees = (text) => page.getByText(text).first().waitFor();
const step = async (name, fn) => {
  await fn();
  console.log('ok -', name);
};
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('gymtime:v1')));
const settle = () => page.waitForTimeout(350);
const onExercise = (name, set) => page.locator('.do', { hasText: name }).filter({ hasText: set || '' }).waitFor();
const tapDone = async () => {
  await page.locator('.workout:not(.busy) .do').click();
  await page.locator('.workout:not(.busy)').waitFor().catch(() => {});
};

await page.goto(URL_);

await step('first run offers three ways to start', async () => {
  await sees('How do you want to start?');
  await shot('01-welcome');
});

await step('a ready-made plan sets up workouts and a spaced week', async () => {
  await page.getByText('Give me a plan').click();
  await sees('Push · Pull · Legs');
  await shot('02-presets');
  await page.getByText('Push · Pull · Legs').click();
  await sees('Use this plan');
  await settle();
  await shot('03-preset-preview');
  await tap('Use this plan');
  await sees('Is it gym time?');
  const d = await data();
  assert.equal(d.workouts.length, 3);
  assert.deepEqual(d.week.map((x) => !!x), [true, false, true, false, true, false, false]);
  assert.equal(d.planKind, 'auto');
});

await step('your own workout: typed, pasted, muscles guessed', async () => {
  await page.getByText('Plan', { exact: true }).click();
  await sees('Your week');
  await shot('04-plan');
  await tap('New workout');
  await page.getByLabel('Workout name').fill('Physio rehab');
  await tap('Add exercise');
  await page.getByLabel('Exercise name').fill('Goblet squat');
  await page.getByLabel('Exercise name').blur();
  await sees('Quads · Glutes');
  await page.getByLabel('Weight').fill('12.5');
  await tap('Paste a list');
  await page.getByLabel('Exercises, one per line').fill('Wall slides 2x15\nPlank 3x30s\nHamstring curl 3x12 20kg');
  await tap('Add these');
  await sees('Hamstrings · Glutes');
  await settle();
  await shot('05-editor');
  await tap('Done');
  await sees('Physio rehab');
  const d = await data();
  const w = d.workouts.find((x) => x.name === 'Physio rehab');
  assert.deepEqual(w.exercises.map((e) => [e.name, e.sets, e.reps, e.weight, e.timed]), [
    ['Goblet squat', 3, 10, 12.5, false],
    ['Wall slides', 2, 15, 0, false],
    ['Plank', 3, 30, 0, true],
    ['Hamstring curl', 3, 12, 20, false],
  ]);
});

await step('space them out: add the new workout, limit the days', async () => {
  await tap('Space them out for me');
  await sees('Your best week');
  await tap('More Physio rehab');
  await tap('Sunday');
  await tap('Saturday');
  await sees('Every muscle gets at least');
  await settle();
  await shot('06-arrange');
  await tap('Use this week');
  const d = await data();
  assert.equal(d.week.filter(Boolean).length, 4);
  assert.equal(d.week[5], null);
  assert.equal(d.week[6], null);
});

await step('exact schedule: put a workout on a day by hand', async () => {
  await page.locator('.row', { hasText: 'Sat' }).click();
  await sees('Saturday');
  await page.locator('.sheet').getByText('Leg day').click();
  const d = await data();
  assert.equal(d.planKind, 'manual');
  assert.equal(d.week[5], d.workouts.find((w) => w.name === 'Leg day').id);
});

// From here on, pretend the plan has Push day today so the flow is the same every day of the week.
await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('gymtime:v1'));
  const today = (new Date().getDay() + 6) % 7;
  d.week = d.week.map(() => null);
  d.week[today] = d.workouts.find((w) => w.name === 'Push day').id;
  d.week[(today + 2) % 7] = d.workouts.find((w) => w.name === 'Leg day').id;
  d.planKind = 'auto';
  localStorage.setItem('gymtime:v1', JSON.stringify(d));
});
await page.goto(URL_);

await step("yes -> today's planned workout, preview, time", async () => {
  await sees('Is it gym time?');
  await settle();
  await shot('07-home');
  await tap('Yes');
  await sees('Your plan has this for you today');
  await sees('Push day');
  await sees('Chest · Shoulders · Triceps'); // the muscles it works hardest
  await tap('15 minutes less');
  await sees('45 min');
  await settle();
  await shot('08-preview');
});

await step('GO: one big button per set, adjust weight, undo', async () => {
  await tap('GO');
  await sees('Tap when done');
  await sees('Set 1 of 3');
  // No weight yet on a preset: type one in.
  await page.getByRole('button', { name: /^Weight:/ }).click();
  await page.getByLabel('Weight', { exact: true }).fill('40');
  await page.getByLabel('Weight', { exact: true }).press('Enter');
  await sees('8 × 40 kg');
  await sees('Each side of the bar: 10'); // 40 kg = the 20 kg bar + 10 a side
  await settle();
  await shot('09-workout');
  await tapDone();
  await sees('Set 2 of 3');
  await sees('Resting 0:0'); // the button doubles as a rest clock
  assert.equal(await page.locator('.do-dots .dot.done').count(), 1);
  await sees('8 × 40 kg'); // weight carried to the next set
  await tap('More Weight');
  await sees('8 × 42.5 kg');
  await tap('Less Reps');
  await sees('7 × 42.5 kg');
  await tapDone();
  await sees('Set 3 of 3');
  await sees('8 × 42.5 kg'); // reps go back to the plan, weight stays
  await tap('Undo');
  await sees('Set 2 of 3');
  await tapDone();
  await sees('Set 3 of 3');
  assert.equal((await data()).session.cursor, 2);
});

await step('closing and reopening the app resumes the workout', async () => {
  await page.goto(URL_);
  await sees('Set 3 of 3');
  await sees('Bench press');
});

await step('skip, then finish; weights are remembered', async () => {
  await tapDone();
  await onExercise('Overhead press', 'Set 1 of 3');
  await tap('Skip');
  await tap('Skip it');
  await onExercise('Incline dumbbell press');
  await tap('End');
  await sees('End this workout?');
  await tap('End and save');
  await sees('Good work.');
  await settle();
  await shot('10-done');
  // The summary picture (this browser has no share sheet, so it is shown instead).
  await tap('Share');
  const card = page.getByAltText('Summary of Push day');
  await card.waitFor();
  await page.waitForFunction(() => document.querySelector('.share-preview')?.naturalWidth === 1080);
  await settle();
  await shot('10b-share-card');
  await tap('Close');
  const d = await data();
  assert.equal(d.session, null);
  assert.equal(d.history.length, 1);
  assert.equal(d.history[0].sets.length, 3);
  assert.equal(d.workouts.find((w) => w.name === 'Push day').exercises[0].weight, 42.5);
  assert.deepEqual(d.timing, {}); // sets ticked off within seconds are not learned from
  await tap('Finish');
  await sees('is done for today');
});

await step('already done today -> pick from the list', async () => {
  await tap('Yes');
  await sees('Pick a workout');
  await sees('Push day is already done today');
  await shot('11-pick');
  await page.getByText('Leg day').click();
  await sees("Today's workout");
});

await step('locked mode: set up with fingerprint, GO, cannot leave', async () => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await page.getByRole('switch', { name: 'Locked mode' }).click();
  await sees('Hit GO and Gym Time takes over the screen.');
  await settle();
  await shot('12-lock-setup');
  await tap('Unlock with fingerprint or face');
  await sees('Start your music first');
  assert.equal((await data()).settings.lockAuth.type, 'biometric');
  await tap('GO');
  await sees('Tap when done');
  assert.equal(await page.getByRole('button', { name: 'End', exact: true }).count(), 0);
  await page.goBack().catch(() => {});
  await sees('Tap when done'); // back button does nothing
  await tapDone();
  await sees('Set 2 of 3');
  await settle();
  await shot('13-locked');
});

await step('letting go of the lock early keeps you locked', async () => {
  const lock = page.getByRole('button', { name: /Hold for 5 seconds/ });
  await lock.dispatchEvent('pointerdown');
  await page.waitForTimeout(1500);
  await shot('14-holding');
  await lock.dispatchEvent('pointerup');
  await sees('Hold the lock for 5 seconds to unlock');
  assert.equal((await data()).session.locked, true);
});

await step('holding 5 seconds -> are you sure -> fingerprint -> unlocked', async () => {
  const lock = page.getByRole('button', { name: /Hold for 5 seconds/ });
  await lock.dispatchEvent('pointerdown');
  await sees('Are you sure you want to disturb your valuable gym time?');
  await settle();
  await shot('15-are-you-sure');
  await tap('Back to my workout');
  assert.equal((await data()).session.locked, true);

  await lock.dispatchEvent('pointerdown');
  await sees('Are you sure you want to disturb your valuable gym time?');
  await tap('Unlock anyway');
  await page.getByRole('button', { name: 'End', exact: true }).waitFor();
  assert.equal((await data()).session.locked, false);
  await tap('End');
  await tap('End and save');
  await sees('You unlocked before the end.');
  await tap('Finish');
});

await step('history lists both workouts', async () => {
  await sees('2 of 2 this week').catch(() => sees('this week'));
  await page.getByText('History', { exact: true }).click();
  await sees('Last 5 weeks');
  await sees('1 day trained');
  await sees('Leg day');
  await page.getByText('Push day').first().click();
  await sees('8×40, 7×42.5, 8×42.5');
  await settle();
  await shot('16-history');
  await page.goBack();
});

await step('a workout logged by mistake can be deleted from history', async () => {
  await page.getByText('History', { exact: true }).click();
  const before = (await data()).history.length;
  await page.locator('.history-item', { hasText: 'Push day' }).first().click();
  await page.locator('.history-item[open]').getByRole('button', { name: 'Delete' }).click();
  await sees('It comes out of your history and your progress.');
  await page.locator('.sheet').getByRole('button', { name: 'Delete' }).click();
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('gymtime:v1')).history.length === n - 1, before);
  assert.ok(!(await data()).history.some((e) => e.name === 'Push day'));
  await page.goBack();
});

await step('swiping in from the left edge goes back', async () => {
  await page.getByText('Plan', { exact: true }).click();
  await sees('Your workouts');
  const swipe = (fromX, toX) => page.evaluate(([a, b]) => {
    const touch = (x) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 400 });
    document.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(a)], changedTouches: [touch(a)], bubbles: true }));
    document.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(b)], bubbles: true }));
  }, [fromX, toX]);
  await swipe(200, 320); // a swipe in the middle of the screen is just a swipe
  await page.waitForTimeout(200);
  await sees('Your workouts');
  await swipe(8, 150);
  await sees('Is it gym time?');
});

await step('settings: units and the roadmap', async () => {
  await page.getByText('Settings', { exact: true }).click();
  await sees('Leaderboards');
  await tap('lb');
  assert.equal((await data()).settings.unit, 'lb');
  await tap('kg');
  await shot('17-settings');
});

await step('progress: a trend per exercise, and a nudge to go heavier when it is earned', async () => {
  // Three weeks of leg days, each finished as planned.
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('gymtime:v1'));
    const leg = d.workouts.find((w) => w.name === 'Leg day');
    leg.exercises[0].weight = 70;
    const day = 86_400_000;
    const session = (daysAgo, kg) => ({
      id: `seed-${daysAgo}`, workoutId: leg.id, name: 'Leg day', startedAt: Date.now() - daysAgo * day, endedAt: Date.now() - daysAgo * day + 3_000_000,
      allottedMin: 60, locked: false, setsPlanned: 3, bests: [],
      sets: [0, 1, 2].map((i) => ({ name: 'Squat', setIndex: i, reps: 8, weight: kg, timed: false, seconds: 150 })),
    });
    d.history = d.history.filter((e) => e.name !== 'Leg day'); // the half-done one from the locked-mode steps
    d.history.push(session(7, 70), session(14, 65), session(21, 60));
    const today = (new Date().getDay() + 6) % 7;
    d.week = d.week.map(() => null);
    d.week[today] = leg.id;
    d.settings.lockMode = false;
    localStorage.setItem('gymtime:v1', JSON.stringify(d));
  });
  await page.goto(URL_);
  await page.getByText('History', { exact: true }).click();
  await tap('Progress');
  await sees('▲ 10 kg since you started');
  await page.getByText('Squat', { exact: true }).click();
  await sees('Best 70 kg × 8');
  await settle();
  await shot('18-progress');

  await page.goto(URL_);
  await tap('Yes');
  await page.getByText(/Pick a workout|Do something else/).first().waitFor();
  if (await page.getByText('Pick a workout').count()) await page.locator('.choice', { hasText: 'Leg day' }).click();
  await tap('GO');
  await sees('8 × 70 kg');
  await page.getByText('You finished every set last time. Go up to 72.5 kg?').click();
  await sees('8 × 72.5 kg');
  assert.equal(await page.getByText('Go up to').count(), 0);
  await settle();
  await shot('19-step-up');
  await tap('End');
  await tap('End workout');
});

await browser.close();
server.close();
assert.deepEqual(errors, [], 'no errors in the browser console');
console.log('\nAll good.');
