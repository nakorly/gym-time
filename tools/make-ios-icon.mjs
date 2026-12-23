// Renders www/icons/icon.svg into the iPhone app icon and launch image.
// Needs Playwright (only for this script): node tools/make-ios-icon.mjs

import { readFile } from 'node:fs/promises';
import { chromium } from './playwright.mjs';

const svg = await readFile(new URL('../www/icons/icon.svg', import.meta.url), 'utf8');
const assets = new URL('../ios/App/App/Assets.xcassets/', import.meta.url);
const BLUE = '#1d4dff';

// The App Store wants one 1024px icon: square corners, no transparency
// (iOS rounds the corners itself).
const square = svg.replace('rx="112"', 'rx="0"');
// The launch image is cropped to the middle of the screen, so the dumbbell
// sits small in the centre of a big blue square.
const artOnly = svg.replace(/<rect width="512" height="512"[^>]*\/>/, '');

const jobs = [
  { path: 'AppIcon.appiconset/AppIcon-512@2x.png', size: 1024, source: square, scale: 1 },
  ...['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'].map((name) => ({
    path: `Splash.imageset/${name}`,
    size: 2732,
    source: artOnly,
    scale: 0.22,
  })),
];

const browser = await chromium.launch();
for (const { path, size, source, scale } of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0;background:${BLUE}}
    div{width:${size}px;height:${size}px;display:grid;place-items:center}
    svg{width:${size * scale}px;height:${size * scale}px}</style><div>${source}</div>`);
  await page.screenshot({ path: new URL(path, assets).pathname }); // opaque, so no alpha channel
  await page.close();
  console.log('wrote', path);
}
await browser.close();
