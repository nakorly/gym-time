// Renders icons/icon.svg into the PNG sizes phones ask for.
// Needs Playwright (only for this script): node tools/make-icons.mjs

import { readFile } from 'node:fs/promises';
import { chromium } from './playwright.mjs';

const dir = new URL('../www/icons/', import.meta.url);
const svg = await readFile(new URL('icon.svg', dir), 'utf8');
const square = svg.replace('rx="112"', 'rx="0"'); // phones round the corners themselves

const jobs = [
  { file: 'icon-192.png', size: 192, source: svg, transparent: true },
  { file: 'icon-512.png', size: 512, source: svg, transparent: true },
  // Maskable icons get cropped to a circle or squircle, so the art is shrunk into the safe middle.
  { file: 'icon-maskable-512.png', size: 512, source: square, scale: 0.78 },
  { file: 'apple-touch-icon.png', size: 180, source: square, scale: 0.92 },
];

// Android launcher icons. The "foreground" is the dumbbell alone on a larger
// transparent canvas; Android adds the blue background and cuts the shape.
const res = new URL('../android/app/src/main/res/', import.meta.url);
const artOnly = svg.replace(/<rect width="512" height="512"[^>]*\/>/, '');
const round = svg.replace('rx="112"', 'rx="256"');
for (const [density, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const out = (name) => new URL(`mipmap-${density}/${name}`, res).pathname;
  jobs.push({ path: out('ic_launcher.png'), size: px, source: svg, transparent: true });
  jobs.push({ path: out('ic_launcher_round.png'), size: px, source: round, transparent: true });
  jobs.push({ path: out('ic_launcher_foreground.png'), size: px * 2.25, source: artOnly, scale: 0.6, transparent: true });
}

const browser = await chromium.launch();
for (const { file, path, size, source, scale = 1, transparent = false } of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0;background:${transparent ? 'transparent' : '#1d4dff'}}
    div{width:${size}px;height:${size}px;display:grid;place-items:center}
    svg{width:${size * scale}px;height:${size * scale}px}</style><div>${source}</div>`);
  await page.screenshot({ path: path ?? new URL(file, dir).pathname, omitBackground: transparent });
  await page.close();
  console.log('wrote', file ?? path.split('/res/')[1]);
}
await browser.close();
