// Getting the app onto the home screen with its own icon.

import { h } from './dom.js';
import { platform } from './lock.js';
import { isNative } from './native.js';

let deferredPrompt = null;

export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });
  window.addEventListener('appinstalled', () => (deferredPrompt = null));
}

export const isInstalled = () =>
  isNative() ||
  window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches || navigator.standalone === true;

// A small, dismissable nudge for the home screen of the web version: the app
// is much nicer with its own icon. Null when installed or already dismissed.
export function installChip(dismissed, onDismiss) {
  if (isInstalled() || dismissed) return null;
  const ios = platform() === 'ios';
  if (!deferredPrompt && !ios) return null; // this browser has no way to install it
  const chip = h('div', { class: 'install-chip' },
    deferredPrompt
      ? h('button', { class: 'install-go', type: 'button', onclick: async () => {
          deferredPrompt.prompt();
          await deferredPrompt.userChoice.catch(() => null);
          deferredPrompt = null;
          chip.remove();
        } }, 'Install Gym Time as an app')
      : h('span', { class: 'install-go' }, 'Add to your home screen: tap Share, then “Add to Home Screen”.'),
    h('button', { class: 'install-x', type: 'button', 'aria-label': 'Dismiss', onclick: () => {
      chip.remove();
      onDismiss();
    } }, '×'));
  return chip;
}

// A card for the settings screen, or null when already installed.
export function installer() {
  if (isInstalled()) return null;
  if (deferredPrompt) {
    return h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => null);
      deferredPrompt = null;
    } }, 'Add Gym Time to your home screen');
  }
  const steps =
    platform() === 'ios'
      ? 'In Safari, tap the Share button, then "Add to Home Screen".'
      : 'Open your browser menu and choose "Install app" or "Add to Home screen".';
  return h('div', { class: 'card setting' }, h('span', {}, `Use it like a normal app: ${steps}`));
}

const ANDROID_APP = 'https://github.com/nakorly/gym-time/releases/download/android-latest/gym-time.apk';

// On an Android phone's browser: the full app, which can pin the phone and
// control music. Null everywhere else.
export function androidAppCard() {
  if (isNative() || platform() !== 'android') return null;
  return h('div', { class: 'card stack' },
    h('p', {}, 'The full Android app can also lock your phone to your workout and control your music.'),
    h('a', { class: 'btn btn-primary', href: ANDROID_APP }, 'Download the Android app'),
    h('p', { class: 'hint' }, 'Open the file when it has downloaded. Android asks once to allow installing from your browser. Workouts saved here do not move over by themselves: use Save a backup, then Restore in the app.'));
}
