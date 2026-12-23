// Accounts, backup, the friends feed and leaderboards, through the real app
// screens and a real (local) backend. Two people, three phones.
//
// Needs the local backend running: see backend/README.md.

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '../tools/playwright.mjs';
import { execFileSync } from 'node:child_process';
import { LOCAL, emailedCode } from './local-backend.mjs';

// What the owner would do in the Supabase dashboard.
const dashboardSql = (q) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();

process.env.PORT = process.env.PORT || '5196';
const { server } = await import('../tools/serve.mjs');
const URL_ = `http://localhost:${process.env.PORT}/`;
const SHOTS = process.env.SHOTS;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

// A pretend camera, so filming a set can be tested.
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const errors = [];
const stamp = Date.now().toString(36);

const phones = [];

// A fresh phone with the app pointed at the local backend.
async function phone() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
    colorScheme: 'dark',
    permissions: ['camera'],
  });
  await context.addInitScript((cfg) => (window.GYMTIME_CONFIG = cfg), { supabaseUrl: LOCAL.supabaseUrl, supabaseKey: LOCAL.supabaseKey });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL_);
  const p = {
    page,
    tap: (text) => page.getByRole('button', { name: text, exact: true }).click(),
    sees: (text) => page.getByText(text).first().waitFor(),
    data: () => page.evaluate(() => JSON.parse(localStorage.getItem('gymtime:v1'))),
    shot: async (name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` })),
  };
  phones.push(p);
  return p;
}

async function signIn(p, email, username) {
  await p.tap('Sign in');
  await p.page.getByLabel('Email address').fill(email);
  await p.tap('Email me a code');
  await p.sees('Check your email');
  await p.page.getByLabel('The 6-digit code').fill(await emailedCode(email)); // signs in by itself at 6 digits
  if (username) {
    await p.sees('Pick a username');
    await p.page.getByLabel('Username').fill(username);
    await p.tap('Done');
  }
  await p.sees(`Signed in as @`);
}

// Whatever day of the week the test runs on, start Leg day (there is a squat to rank).
async function startLegDay(p) {
  await p.tap('Yes');
  await p.page.getByText(/Pick a workout|Do something else/).first().waitFor();
  if (!(await p.page.getByText('Pick a workout').count())) await p.tap('Do something else');
  await p.page.locator('.choice', { hasText: 'Leg day' }).click(); // the button, not "Leg day is already done today"
  await p.tap('GO');
  await p.sees('Tap when done');
}

const step = async (name, fn) => {
  try {
    await fn();
  } catch (err) {
    // Keep a picture of every phone at the moment it went wrong.
    if (SHOTS) for (const [i, p] of phones.entries()) await p.page.screenshot({ path: `${SHOTS}/failed-phone-${i + 1}.png` }).catch(() => {});
    throw err;
  }
  console.log('ok -', name);
};

const anaEmail = `ana-${stamp}@example.com`;
const anaName = `ana_${stamp}`;
const benEmail = `ben-${stamp}@example.com`;
const benName = `ben_${stamp}`;

const ana = await phone();

await step('Ana sets up a plan, then signs in with an emailed code', async () => {
  await ana.page.getByText('Give me a plan').click();
  await ana.page.getByText('Push · Pull · Legs').click();
  await ana.tap('Use this plan');
  await ana.sees('Is it gym time?');
  await ana.page.getByText('Friends', { exact: true }).click();
  await ana.sees('Lift with your friends');
  await ana.shot('c1-friends-signed-out');
  await signIn(ana, anaEmail, anaName);
  const d = await ana.data();
  assert.deepEqual(d.account, { email: anaEmail, username: anaName, sharing: true });
});

await step('her plan is backed up without her doing anything', async () => {
  await ana.page.waitForFunction(() => {
    const d = JSON.parse(localStorage.getItem('gymtime:v1'));
    return d.backedUpAt > 0 && d.backedUpAt >= d.changedAt;
  });
});

await step('she does a workout; it is saved and shared when she finishes', async () => {
  await ana.page.goto(URL_);
  await startLegDay(ana);
  await ana.page.getByRole('button', { name: /^Weight:/ }).click();
  await ana.page.getByLabel('Weight', { exact: true }).fill('100');
  await ana.page.getByLabel('Weight', { exact: true }).press('Enter');
  await ana.sees('8 × 100 kg');
  for (let i = 0; i < 3; i++) {
    await ana.page.locator('.workout:not(.busy) .do').click();
    await ana.page.locator('.workout:not(.busy)').waitFor();
  }
  await ana.tap('End');
  await ana.tap('End and save');
  await ana.sees('Saved and shared with your followers.');
  await ana.shot('c2-done-shared');
  assert.equal((await ana.data()).history[0].synced, true);
  await ana.tap('Finish');
});

const ben = await phone();

await step('Ben signs up; his feed is empty until he follows Ana', async () => {
  await ben.page.getByText('Give me a plan').click();
  await ben.page.getByText('Full body').first().click();
  await ben.tap('Use this plan');
  await ben.page.getByText('Friends', { exact: true }).click();
  await signIn(ben, benEmail, benName);
  await ben.sees('Nothing here yet.');
  await ben.tap('Find a friend');
  await ben.page.getByLabel("A friend's username").fill('nobody_at_all_zz');
  await ben.tap('Follow');
  await ben.sees('Nobody is called @nobody_at_all_zz.');
  await ben.page.getByLabel("A friend's username").fill(`@${anaName}`);
  await ben.tap('Follow');
  await ben.sees(`Following @${anaName}`);
  await ben.tap('Feed');
  await ben.sees('Leg day');
  await ben.sees('3 sets · 2,400 kg');
  await ben.sees('Squat 100 kg');
  await ben.page.waitForTimeout(300);
  await ben.shot('c3-feed');
});

await step('kudos, profiles and following back', async () => {
  await ben.page.getByRole('button', { name: `Give kudos to @${anaName}` }).click();
  await ben.page.getByRole('button', { name: `Give kudos to @${anaName}`, pressed: true }).waitFor();

  // Ben opens her profile from the feed.
  await ben.page.getByRole('button', { name: `@${anaName}`, exact: true }).first().click();
  await ben.sees('Best lifts');
  await ben.sees('1 follower · 0 following');
  await ben.sees('Squat');
  await ben.sees('Lately');
  await ben.page.waitForTimeout(300);
  await ben.shot('c8-profile');
  await ben.page.goBack();

  // Ana sees the kudos on her workout, and that Ben follows her.
  await ana.page.getByText('Friends', { exact: true }).click();
  await ana.page.getByLabel('1 kudos').waitFor();
  await ana.tap('People');
  await ana.sees('Followers · 1');
  await ana.page.waitForTimeout(300);
  await ana.shot('c9-people');
  await ana.tap('Follow back');
  await ana.sees('Following · 1');
  // She can look at him now, then decides one-way is enough.
  await ana.page.getByRole('button', { name: `@${benName}`, exact: true }).first().click();
  await ana.sees('Follows you');
  await ana.tap('Unfollow');
  await ana.tap('Follow back'); // the profile now offers it again
  await ana.tap('Unfollow');
  await ana.page.goto(URL_);
});

await step('leaderboards: friends and everyone, in the viewer\'s units', async () => {
  await ben.tap('Boards');
  await ben.page.getByLabel('Exercise').selectOption('Squat');
  await ben.sees(`@${anaName}`);
  await ben.sees('100 kg');
  await ben.page.waitForTimeout(300);
  await ben.shot('c4-leaderboard');
  await ben.tap('Everyone');
  await ben.sees(`@${anaName}`);

  // Ben thinks in pounds.
  await ben.page.goto(URL_);
  await ben.page.getByText('Settings', { exact: true }).click();
  await ben.tap('lb');
  await ben.page.goto(URL_);
  await ben.page.getByText('Friends', { exact: true }).click();
  await ben.tap('Boards');
  await ben.page.getByLabel('Exercise').selectOption('Squat');
  await ben.sees('220.5 lb');
});

await step('a record-sized lift waits for a video on the everyone board', async () => {
  await startLegDay(ana);
  await ana.page.getByRole('button', { name: /^Weight:/ }).click();
  await ana.page.getByLabel('Weight', { exact: true }).fill('250');
  await ana.page.getByLabel('Weight', { exact: true }).press('Enter');
  await ana.sees('8 × 250 kg');
  await ana.page.locator('.workout:not(.busy) .do').click();
  await ana.page.locator('.workout:not(.busy)').waitFor();
  await ana.tap('End');
  await ana.tap('End and save');
  await ana.sees('Saved and shared with your followers.');
  await ana.tap('Finish');

  // Ben (in pounds) still sees her 100 kg, not the 250.
  await ben.tap('Feed');
  await ben.tap('Boards');
  await ben.page.getByLabel('Exercise').selectOption('Squat');
  await ben.tap('Everyone');
  await ben.sees('220.5 lb');
  assert.equal(await ben.page.getByText('551 lb').count(), 0);
  // Among friends it is trusted.
  await ben.tap('Friends');
  await ben.sees('551 lb');

  // Ana is told why, and what to do.
  await ana.page.getByText('Friends', { exact: true }).click();
  await ana.tap('Boards');
  await ana.page.getByLabel('Exercise').selectOption('Squat');
  await ana.tap('Everyone');
  await ana.sees('Your 250 kg × 8 needs a video to count here');
  await ana.sees('Squat lifts of 200 kg or more need a video');
  await ana.page.waitForTimeout(300);
  await ana.shot('c6-needs-video');
});

await step('she adds the video; now it counts and anyone can watch or report it', async () => {
  await ana.page.locator('#proof-file').setInputFiles({ name: 'squat-250.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(4096) });
  await ana.sees('Video added. Your lift counts.');
  await ana.page.getByRole('button', { name: 'Watch your video' }).waitFor();
  assert.equal(await ana.page.getByText('needs a video to count here').count(), 0);

  await ben.tap('Everyone');
  await ben.sees('551 lb');
  await ben.page.getByRole('button', { name: `Watch @${anaName}'s video` }).click();
  await ben.page.getByLabel('Proof video').waitFor();
  await ben.page.waitForTimeout(300);
  await ben.shot('c7-watch-video');
  await ben.tap('This does not show that lift');
  await ben.sees('Thanks. We will take a look.');
  await ben.page.goto(URL_);
  await ben.page.getByText('Friends', { exact: true }).click();
});

await step('the owner makes Ben a referee; he rejects the video from the app', async () => {
  assert.equal(await ben.page.getByText('Referee the proof videos').count(), 0);
  dashboardSql(`insert into public.admins select id from public.profiles where username = '${benName}'`);
  await ben.tap('People');
  await ben.tap('Referee the proof videos');
  await ben.sees(`@${anaName} · Squat 551 lb`);
  await ben.sees('Reported once');
  await ben.page.waitForTimeout(300);
  await ben.shot('c10-referee');
  await ben.tap('Watch');
  await ben.page.getByLabel('Proof video').waitFor();
  await ben.tap('Close');
  await ben.tap('Reject');
  await ben.sees('Rejected. That lift no longer counts.');
  await ben.sees('No videos waiting.');
  await ben.page.goBack();

  // Her 250 is off the everyone board again and she is asked for a new video.
  await ana.page.goto(URL_);
  await ana.page.getByText('Friends', { exact: true }).click();
  await ana.tap('Boards');
  await ana.page.getByLabel('Exercise').selectOption('Squat');
  await ana.tap('Everyone');
  await ana.sees('Your 250 kg × 8 needs a video to count here');
});

await step('she films her next record inside the workout; the video attaches itself', async () => {
  await ana.page.goto(URL_);
  await startLegDay(ana);
  assert.equal(await ana.page.getByText('Record-sized lift.').count(), 1, 'the template weight is 250: already record-sized');
  await ana.page.getByRole('button', { name: /^Weight:/ }).click();
  await ana.page.getByLabel('Weight', { exact: true }).fill('260');
  await ana.page.getByLabel('Weight', { exact: true }).press('Enter');
  await ana.page.getByText('Record-sized lift. Film it so it counts for everyone.').click();
  await ana.sees('Prop the phone up');
  await ana.page.waitForTimeout(400);
  await ana.shot('c11-recorder');
  await ana.tap('Start');
  await ana.page.getByRole('timer').waitFor();
  await ana.tap('Start now');
  await ana.sees('Tap anywhere to stop');
  await ana.page.waitForTimeout(1500);
  await ana.page.getByRole('button', { name: 'Stop recording' }).click();
  await ana.tap('Keep it');
  await ana.sees('Filmed. Tap to retake.');
  await ana.page.waitForTimeout(300);
  await ana.shot('c12-filmed');
  await ana.page.locator('.workout:not(.busy) .do').click();
  await ana.page.locator('.workout:not(.busy)').waitFor();
  await ana.tap('End');
  await ana.tap('End and save');
  await ana.sees('Your video is attached.');
  const d = await ana.data();
  assert.deepEqual([d.history[0].sets[0].weight, d.history[0].sets[0].proven, d.history[0].sets[0].clip], [260, true, undefined]);
  await ana.tap('Finish');

  // Ben, on the everyone board, sees the 260 (573 lb) with its video.
  await ben.page.goto(URL_);
  await ben.page.getByText('Friends', { exact: true }).click();
  await ben.tap('Boards');
  await ben.page.getByLabel('Exercise').selectOption('Squat');
  await ben.tap('Everyone');
  await ben.sees('573 lb');
  await ben.page.getByRole('button', { name: `Watch @${anaName}'s video` }).waitFor();
});

await step('Ana stops sharing: she vanishes from Ben\'s feed and board', async () => {
  await ana.page.goto(URL_);
  await ana.page.getByText('Settings', { exact: true }).click();
  await ana.sees(`@${anaName}`);
  await ana.page.waitForTimeout(300);
  await ana.shot('c5-settings-account');
  await ana.page.getByRole('switch', { name: 'Share my workouts' }).click();
  await ana.page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).account.sharing === false);
  await ben.tap('Feed');
  await ben.sees('Nothing here yet.');
  await ana.page.getByRole('switch', { name: 'Share my workouts' }).click();
  await ana.page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).account.sharing === true);
});

await step('Ana gets a new phone: signing in brings everything back', async () => {
  const newPhone = await phone();
  await newPhone.sees('How do you want to start?');
  await newPhone.tap('Settings');
  await signIn(newPhone, anaEmail, null); // she already has a username
  await newPhone.page.goto(URL_);
  await newPhone.sees('Is it gym time?');
  const d = await newPhone.data();
  assert.equal(d.workouts.length, 3);
  assert.equal(d.history.length, 3);
  assert.deepEqual(d.history.map((e) => e.sets[0].weight), [260, 250, 100]);
  assert.equal(d.workouts.find((w) => w.name === 'Leg day').exercises[0].weight, 260, 'remembered weights come too');
  assert.equal(d.account.username, anaName);
});

await step('two phones, one account: neither silently overwrites the other', async () => {
  // Ana's first phone changes the plan while the account's copy is newer
  // (the new phone restored and saved since).
  const second = phones[phones.length - 1];
  await second.page.getByText('Plan', { exact: true }).click();
  await second.tap('New workout');
  await second.page.getByLabel('Workout name').fill('Second phone day');
  await second.tap('Add exercise');
  await second.page.getByLabel('Exercise name').fill('Lunges');
  await second.tap('Done');
  await second.page.goto(URL_);
  await second.page.waitForFunction(() => {
    const d = JSON.parse(localStorage.getItem('gymtime:v1'));
    return d.backedUpAt >= d.changedAt && d.workouts.length === 4;
  });

  // Back on the first phone: a small edit, then reopening the app.
  await ana.page.goto(URL_);
  await ana.page.getByText('Plan', { exact: true }).click();
  await ana.tap('New workout');
  await ana.page.getByLabel('Workout name').fill('First phone day');
  await ana.tap('Add exercise');
  await ana.page.getByLabel('Exercise name').fill('Dips');
  await ana.tap('Done');
  await ana.page.goto(URL_);
  await ana.page.waitForFunction(() => JSON.parse(localStorage.getItem('gymtime:v1')).restorePending === true);
  await ana.page.goto(URL_); // next launch: she is asked
  await ana.sees('You have a saved copy');
  await ana.tap('Use my saved copy');
  await ana.page.waitForFunction(() => {
    const d = JSON.parse(localStorage.getItem('gymtime:v1'));
    return !d.restorePending && d.workouts.some((w) => w.name === 'Second phone day') && !d.workouts.some((w) => w.name === 'First phone day');
  });
});

await step('blocking: Ben loses sight of Ana completely, and is not told', async () => {
  await ana.page.goto(URL_);
  await ana.page.getByText('Friends', { exact: true }).click();
  await ana.tap('People');
  await ana.page.getByRole('button', { name: `@${benName}`, exact: true }).first().click();
  await ana.tap(`Block @${benName}`);
  await ana.tap('Block');
  await ana.sees(`Blocked @${benName}`);
  await ana.sees('You blocked this person.');

  await ben.page.goto(URL_);
  await ben.page.getByText('Friends', { exact: true }).click();
  await ben.sees('Nothing here yet.');
  await ben.tap('Find a friend');
  await ben.page.getByLabel("A friend's username").fill(anaName);
  await ben.tap('Follow');
  await ben.sees('You cannot follow that account.');
});

await step('sign out keeps the phone working; deleting the account removes her online', async () => {
  await ben.page.goto(URL_);
  await ben.page.getByText('Settings', { exact: true }).click();
  await ben.tap('Sign out');
  await ben.sees('Back up your workouts and share them with friends.');
  assert.equal((await ben.data()).workouts.length, 1);

  await ana.page.goto(URL_);
  await ana.page.getByText('Settings', { exact: true }).click();
  await ana.tap('Delete account');
  await ana.tap('Delete my account');
  await ana.sees('Account deleted');
  const d = await ana.data();
  assert.equal(d.account, null);
  assert.equal(d.workouts.length, 4, 'what is on the phone stays');

  // Ben signs back in: Ana is gone from the server.
  await signIn(ben, benEmail, null);
  await ben.page.goto(URL_);
  await ben.page.getByText('Friends', { exact: true }).click();
  await ben.sees('Nothing here yet.');
  await ben.page.goto(URL_);
  await ben.page.getByText('Settings', { exact: true }).click();
  await ben.tap('Delete account');
  await ben.tap('Delete my account');
  await ben.sees('Account deleted');
});

await browser.close();
server.close();
assert.deepEqual(errors, [], 'no errors in the browser console');
console.log('\nAll good.');
