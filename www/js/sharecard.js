// Turns a finished workout into a picture worth sending to someone:
// what you did, not just how long you were there.

import { h, openSheet, toast } from './dom.js';
import { state } from './store.js';
import { volume } from './session.js';
import { exerciseKey } from './progress.js';
import { isNative, native } from './native.js';
import { bigNumber, num } from './format.js';

const W = 1080;
const H = 1350;
const INK = '#f1f3f6';
const MUTED = '#969eab';
const BLUE = '#2a58f5';
const DISPLAY = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';
const TEXT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// The heaviest set of each exercise, heaviest first.
function topLifts(entry) {
  const best = new Map();
  for (const set of entry.sets) {
    if (set.timed || !(set.weight > 0)) continue;
    const key = exerciseKey(set.name);
    const top = best.get(key);
    if (!top || set.weight > top.weight) best.set(key, set);
  }
  return [...best.values()].sort((a, b) => b.weight - a.weight).slice(0, 4);
}

function fitText(ctx, text, maxWidth, size, family, weight = 900) {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${family}`;
    px -= 4;
  } while (ctx.measureText(text).width > maxWidth && px > 40);
}

export async function drawCard(entry) {
  await document.fonts?.load(`900 100px "Big Shoulders Display"`).catch(() => {});
  const unit = state.settings.unit;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const PAD = 84;

  ctx.fillStyle = '#0d0f13';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = BLUE;
  ctx.fillRect(0, 0, W, 16);

  // Brand and date.
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#7d9cff';
  ctx.font = `800 40px ${TEXT}`;
  ctx.fillText('GYM TIME', PAD, 130);
  ctx.fillStyle = MUTED;
  ctx.font = `500 36px ${TEXT}`;
  const date = new Date(entry.startedAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  ctx.textAlign = 'right';
  ctx.fillText(date, W - PAD, 130);
  ctx.textAlign = 'left';

  // The workout's name, as big as it fits.
  ctx.fillStyle = INK;
  fitText(ctx, entry.name.toUpperCase(), W - 2 * PAD, 200, DISPLAY);
  ctx.fillText(entry.name.toUpperCase(), PAD, 360);

  // Three numbers.
  const minutes = Math.max(1, Math.round((entry.endedAt - entry.startedAt) / 60000));
  const lifted = volume(entry);
  const stats = [[String(minutes), 'minutes'], [String(entry.sets.length), entry.sets.length === 1 ? 'set' : 'sets'], lifted > 0 && [bigNumber(lifted), `${unit} lifted`]].filter(Boolean);
  const gap = 24;
  const tileW = (W - 2 * PAD - gap * (stats.length - 1)) / stats.length;
  stats.forEach(([value, label], i) => {
    const x = PAD + i * (tileW + gap);
    ctx.fillStyle = '#171a20';
    ctx.beginPath();
    ctx.roundRect(x, 430, tileW, 230, 36);
    ctx.fill();
    ctx.fillStyle = INK;
    fitText(ctx, value, tileW - 56, 130, DISPLAY);
    ctx.fillText(value, x + 28, 570);
    ctx.fillStyle = MUTED;
    ctx.font = `500 34px ${TEXT}`;
    ctx.fillText(label, x + 28, 625);
  });

  // The lifts themselves.
  let y = 770;
  const lifts = topLifts(entry);
  const bests = new Set((entry.bests || []).map((b) => exerciseKey(b.name)));
  for (const lift of lifts) {
    ctx.fillStyle = INK;
    ctx.font = `600 44px ${TEXT}`;
    const isBest = bests.has(exerciseKey(lift.name));
    ctx.fillText(lift.name + (isBest ? '  ★' : ''), PAD, y, W - 2 * PAD - 330);
    ctx.textAlign = 'right';
    ctx.font = `900 64px ${DISPLAY}`;
    ctx.fillText(`${num(lift.weight)} ${unit} × ${num(lift.reps)}`, W - PAD, y + 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#2e333c';
    ctx.fillRect(PAD, y + 34, W - 2 * PAD, 2);
    y += 104;
  }
  if (bests.size) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 32px ${TEXT}`;
    ctx.fillText('★ new personal best', PAD, y + 4);
  }

  // Footer: who, and whether they stayed locked in.
  const stayedLocked = entry.locked && !entry.unlockedEarly;
  if (stayedLocked) {
    const label = 'LOCKED IN, START TO FINISH';
    ctx.font = `800 34px ${TEXT}`;
    const width = ctx.measureText(label).width + 64;
    ctx.fillStyle = BLUE;
    ctx.beginPath();
    ctx.roundRect(PAD, H - 196, width, 76, 38);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, PAD + 32, H - 146);
  }
  if (state.account?.username) {
    ctx.fillStyle = MUTED;
    ctx.font = `600 38px ${TEXT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`@${state.account.username}`, W - PAD, H - 146);
    ctx.textAlign = 'left';
  }
  return canvas;
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

// Share the picture the best way this device allows.
export async function shareWorkout(entry) {
  try {
    const canvas = await drawCard(entry);
    const name = `gym-time-${new Date(entry.startedAt).toISOString().slice(0, 10)}.png`;

    if (isNative()) {
      await native.shareImage(name, canvas.toDataURL('image/png').split(',')[1], 'Share your workout');
      return;
    }
    const blob = await toBlob(canvas);
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: entry.name }).catch(() => {}); // closing the share sheet is not an error
      return;
    }
    // No share sheet here (most desktop browsers): show it, with a way to keep it.
    const url = URL.createObjectURL(blob);
    openSheet(
      (close) => [
        h('h2', {}, 'Your workout'),
        h('img', { class: 'share-preview', src: url, alt: `Summary of ${entry.name}`, width: W, height: H }),
        h('a', { class: 'btn btn-primary', href: url, download: name }, 'Save picture'),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: close }, 'Close'),
      ],
      { onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000) },
    );
  } catch {
    toast('Could not make the picture.');
  }
}
