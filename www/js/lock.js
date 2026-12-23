// Locked mode plumbing: keep the screen on, go full screen, notice when the
// user leaves, and check the fingerprint / face / PIN on the way out.
//
// In the installed Android app the phone is really pinned to Gym Time (see
// native.js). In a browser that is impossible, so there it goes full screen
// and makes leaving deliberate, slow and visible.

import { state, save } from './store.js';
import { isNative, native } from './native.js';

// --- screen ---------------------------------------------------------------

let wakeLock = null;

export async function keepAwake() {
  if (isNative()) return void native.keepAwake(true);
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {
    /* not supported or refused: the phone may dim, nothing else changes */
  }
}

export function allowSleep() {
  if (isNative()) return void native.keepAwake(false);
  try {
    wakeLock?.release();
  } catch {
    /* already released */
  }
  wakeLock = null;
}

// Start / stop holding the user in the app, as firmly as the platform allows.
export function engageLock() {
  return isNative() ? native.pin() : enterFullscreen();
}

export function releaseLock() {
  return isNative() ? native.unpin() : exitFullscreen();
}

async function enterFullscreen() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* iPhones do not allow this for web apps; installed apps are already full screen */
  }
}

async function exitFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
  } catch {
    /* nothing to exit */
  }
}

// --- noticing when the user leaves ----------------------------------------

const AWAY_THRESHOLD = 5000;

// Called when the app comes back. Returns ms away if it counts as leaving.
export function settleAway() {
  const s = state.session;
  if (!s || !s.hiddenAt) return 0;
  const away = Date.now() - s.hiddenAt;
  s.hiddenAt = null;
  let counted = 0;
  // While the phone is pinned nothing else can be opened, so the only way the
  // app goes out of sight is the screen turning off. That is not leaving.
  if (s.locked && !s.pinned && away > AWAY_THRESHOLD) {
    s.awayMs += away;
    s.leftCount += 1;
    counted = away;
  }
  save({ quiet: true });
  return counted;
}

export function watchPresence(onReturn) {
  document.addEventListener('visibilitychange', () => {
    const s = state.session;
    if (!s) return;
    if (document.visibilityState === 'hidden') {
      s.hiddenAt = Date.now();
      save({ quiet: true });
    } else {
      keepAwake();
      const away = settleAway();
      if (away) onReturn(away);
    }
  });

  // In a browser, any touch in locked mode puts the app back in full screen.
  document.addEventListener('pointerdown', () => {
    if (state.session?.locked && !isNative()) enterFullscreen();
  });
}

// --- proving it is really you ---------------------------------------------

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

// True when the phone can check a fingerprint, face or screen-lock code for us.
export async function biometricAvailable() {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch {
    return false;
  }
}

// Registers a device-bound key. Nothing leaves the phone; it is only used to
// make the phone ask for your fingerprint / face / code when unlocking.
export async function registerBiometric() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Gym Time' },
      user: { id: random(16), name: 'gym-time', displayName: 'Gym Time' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60000,
    },
  });
  return b64(cred.rawId);
}

export async function verifyBiometric(credId) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: unb64(credId) }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  const flags = new Uint8Array(cred.response.authenticatorData)[32];
  return (flags & 0x04) !== 0; // "user verified"
}

export async function hashPin(pin) {
  const text = `gym-time:${pin}`;
  if (crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return b64(digest);
  }
  // Plain-http fallback. The PIN is friction, not security.
  let hsh = 5381;
  for (const ch of text) hsh = ((hsh << 5) + hsh + ch.charCodeAt(0)) | 0;
  return String(hsh);
}

export function platform() {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'other';
}
