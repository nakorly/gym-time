// Accessibility check: runs axe (the standard automated checker) over the
// app's main screens in light and dark. It catches things like text that is
// too faint, controls without a name, and tap targets that are too small.
// Run with: npm run test:a11y   (needs Playwright)

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from '../tools/playwright.mjs';

process.env.PORT = process.env.PORT || '5195';
const { server } = await import('../tools/serve.mjs');
const URL_ = `http://localhost:${process.env.PORT}/`;
const axeSource = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const browser = await chromium.launch();
const problems = [];

// A phone with a few weeks of use behind it, so every screen has content.
const seed = () => {
  const day = 86_400_000;
  const ex = (name, sets, reps, weight, timed = false, muscles = []) => ({ id: name, name, sets, reps, weight, timed, muscles });
  const legs = { id: 'legs', name: 'Leg day', exercises: [ex('Squat', 3, 8, 70, false, ['quads', 'glutes']), ex('Leg curl', 3, 12, 30, false, ['hamstrings']), ex('Plank', 3, 45, 0, true, ['core'])] };
  const push = { id: 'push', name: 'Push day', exercises: [ex('Bench press', 3, 8, 50, false, ['chest']), ex('Overhead press', 3, 8, 30, false, ['shoulders'])] };
  const session = (id, w, daysAgo, kg) => ({
    id, workoutId: w.id, name: w.name, startedAt: Date.now() - daysAgo * day, endedAt: Date.now() - daysAgo * day + 3_000_000, allottedMin: 60, locked: daysAgo % 2 === 0, setsPlanned: 3, bests: [],
    sets: [0, 1, 2].map((i) => ({ name: w.exercises[0].name, setIndex: i, reps: 8, weight: kg, timed: false, seconds: 150 })),
  });
  const today = (new Date().getDay() + 6) % 7;
  const week = Array(7).fill(null);
  week[today] = 'legs';
  week[(today + 2) % 7] = 'push';
  localStorage.setItem('gymtime:v1', JSON.stringify({
    version: 1, workouts: [legs, push], week, planKind: 'auto',
    history: [session('h1', legs, 7, 70), session('h2', push, 9, 50), session('h3', legs, 14, 65), session('h4', legs, 21, 60)],
    timing: {}, session: null,
    settings: { unit: 'kg', minutes: 60, lockMode: false, lockAuth: null, availableDays: Array(7).fill(true) },
  }));
};

async function audit(scheme) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', colorScheme: scheme });
  const page = await context.newPage();
  await page.goto(URL_);
  await page.evaluate(seed);

  const check = async (name) => {
    await page.waitForTimeout(350); // let entrance animations finish: axe reads colours as drawn
    await page.evaluate(axeSource);
    const result = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
    for (const v of result.violations) {
      for (const node of v.nodes) problems.push(`${scheme} · ${name} · ${v.id} (${v.impact}): ${node.target.join(' ')} — ${(node.failureSummary || '').split('\n').slice(1, 2).join(' ').trim()}`);
    }
  };
  const open = async (label) => page.getByText(label, { exact: true }).first().click();
  const home = () => page.goto(URL_);

  await home();
  await check('home');
  await open('Plan');
  await check('plan');
  await page.getByText('Leg day').last().click();
  await check('workout editor');
  await home();
  await open('History');
  await check('history');
  await page.getByRole('button', { name: 'Progress' }).click();
  await check('progress');
  await home();
  await open('Settings');
  await check('settings');
  await home();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await check('gym preview');
  await page.getByRole('switch', { name: 'Locked mode' }).click();
  await check('lock setup sheet');
  await page.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('button', { name: 'GO', exact: true }).click();
  await check('workout');
  await page.locator('.workout:not(.busy) .do').click();
  await page.locator('.workout:not(.busy)').waitFor();
  await page.getByRole('button', { name: 'End', exact: true }).click();
  await check('end sheet');
  await page.getByRole('button', { name: 'End and save' }).click();
  await check('done');
  await context.close();

  // First run, before anything is set up.
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', colorScheme: scheme });
  const first = await fresh.newPage();
  await first.goto(URL_);
  const checkFirst = async (name) => {
    await first.waitForTimeout(350);
    await first.evaluate(axeSource);
    const result = await first.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
    for (const v of result.violations) for (const node of v.nodes) problems.push(`${scheme} · ${name} · ${v.id} (${v.impact}): ${node.target.join(' ')} — ${(node.failureSummary || '').split('\n').slice(1, 2).join(' ').trim()}`);
  };
  await checkFirst('welcome');
  await first.getByText('Give me a plan').click();
  await checkFirst('ready-made plans');
  await fresh.close();
}

await audit('light');
await audit('dark');
await browser.close();
server.close();

const unique = [...new Set(problems)];
if (unique.length) console.log(unique.join('\n'));
assert.equal(unique.length, 0, `${unique.length} accessibility problems found`);
console.log('No accessibility problems found on any screen, light or dark.');
