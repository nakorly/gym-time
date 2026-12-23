// Everything the user sees about locked mode: the setup sheet, the
// hold-for-5-seconds lock button, the "are you sure" wall, and the
// welcome-back note when they wandered off.

import { h, icon, openSheet, toast } from '../dom.js';
import { state, save } from '../store.js';
import { setsLeft } from '../session.js';
import { clock } from '../format.js';
import { biometricAvailable, hashPin, platform, registerBiometric, verifyBiometric } from '../lock.js';
import { isNative, native, nativePlatform } from '../native.js';

export const HOLD_MS = 5000;
const onIphone = () => nativePlatform() === 'ios';
// How the phone itself checks it is you, in the user's words.
const unlockWith = () => (onIphone() ? 'Face ID, Touch ID or your passcode' : 'your fingerprint, face or phone PIN');
const ESCAPE_PHRASE = 'I am leaving my workout early';

// --- "make it a real lock" guide ------------------------------------------

// In the installed app the pin is automatic. The one thing left to the user
// is closing Android's own way out of a pinned app.
function backDoorGuide() {
  return h('details', { class: 'details' },
    h('summary', {}, 'Check the back door is closed'),
    h('p', { class: 'muted' }, 'Android lets you unpin any app by holding Back and Overview together (or swiping up and holding). It normally locks the phone when that happens, so the way out still needs your PIN. Worth checking once:'),
    h('div', { class: 'guide' },
      h('ol', {},
        h('li', {}, 'Open Settings → Security → App pinning (on some phones: More security settings).'),
        h('li', {}, 'Make sure "Ask for PIN before unpinning" (or "Lock device when unpinning") is on.'))),
    h('p', { class: 'muted' }, 'For the same reason your phone locks when a locked workout ends. That is Android, not a fault.'),
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => native.openPinSettings() }, 'Open phone settings'));
}

// iPhones block other apps through Screen Time. There is no back door to
// close, only a permission to grant the first time.
function iphoneLockGuide() {
  return h('details', { class: 'details' },
    h('summary', {}, 'How the lock works on iPhone'),
    h('div', { class: 'guide' },
      h('ol', {},
        h('li', {}, 'The first time you hit GO, iOS asks to let Gym Time use Screen Time. Allow it.'),
        h('li', {}, 'While you train, every other app shows a "restricted" screen instead of opening. Music keeps playing.'),
        h('li', {}, 'It lifts when you finish, or when you hold the lock and unlock.'))));
}

function realLockGuide() {
  if (isNative()) return onIphone() ? iphoneLockGuide() : backDoorGuide();
  const android = h('div', { class: 'guide' },
    h('h3', {}, 'Android: App pinning'),
    h('ol', {},
      h('li', {}, 'Once: Settings → Security → App pinning. Turn it on and ask for your PIN before unpinning.'),
      h('li', {}, 'At the gym: open Recent apps, tap the Gym Time icon, choose Pin.'),
      h('li', {}, 'Now nothing else opens until you unpin with your fingerprint or PIN.')));
  const ios = h('div', { class: 'guide' },
    h('h3', {}, 'iPhone: Guided Access'),
    h('ol', {},
      h('li', {}, 'Once: Settings → Accessibility → Guided Access. Turn it on and set a passcode or Face ID.'),
      h('li', {}, 'At the gym: with Gym Time open, triple-click the side button and tap Start.'),
      h('li', {}, 'Now the phone stays in Gym Time until you triple-click and unlock.')));
  const p = platform();
  return h('details', { class: 'details' },
    h('summary', {}, 'Make it a real lock (blocks every other app)'),
    h('p', { class: 'muted' }, 'Your phone has this built in. Music keeps playing, so start your playlist first.'),
    p === 'ios' ? ios : p === 'android' ? android : [android, ios]);
}

// --- setup ----------------------------------------------------------------

// Explains locked mode and sets up how to unlock. Resolves true once ready.
export function openLockSetup() {
  return new Promise((resolve) => {
    let ready = false;
    openSheet(
      (close) => {
        const action = h('div', { class: 'stack' });
        const finish = (auth) => {
          state.settings.lockAuth = auth;
          save();
          ready = true;
          close();
        };

        const showPin = () => {
          const input = h('input', { class: 'pin-input', type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: '••••', autocomplete: 'off', 'aria-label': 'Choose a 4-digit PIN' });
          const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
            if (!/^\d{4}$/.test(input.value)) return toast('Pick 4 digits');
            finish({ type: 'pin', hash: await hashPin(input.value) });
          } }, 'Save PIN');
          action.replaceChildren(h('p', { class: 'muted' }, 'Choose a 4-digit PIN for leaving locked mode.'), input, saveBtn);
          input.focus();
        };

        const offerDeviceUnlock = async () => {
          if (!(await native.status())?.canAuthenticate) return showPin(); // no screen lock on this phone
          action.replaceChildren(
            h('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish({ type: 'device' }) }, 'Turn on locked mode'),
            h('p', { class: 'hint center' }, `You unlock with ${unlockWith()}.`));
        };

        if (isNative()) offerDeviceUnlock();
        else biometricAvailable().then((ok) => {
          if (!ok) return showPin();
          action.replaceChildren(
            h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
              try {
                finish({ type: 'biometric', credId: await registerBiometric() });
              } catch {
                toast('That did not work. You can use a PIN instead.');
              }
            } }, 'Unlock with fingerprint or face'),
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: showPin }, 'Use a PIN instead'));
        });

        return [
          h('div', { class: 'sheet-icon' }, icon('lock', 28)),
          h('h2', {}, 'Locked mode'),
          onIphone()
            ? h('p', {}, 'Hit GO and every other app is blocked until you are done. No feeds, no messages. Just your next set. The first time, iOS asks you to allow Screen Time access.')
            : isNative()
            ? h('p', {}, 'Hit GO and your phone is pinned to Gym Time. No other apps, no notifications. Just your next set. Android asks you to confirm the pin each time.')
            : h('p', {}, 'Hit GO and Gym Time takes over the screen. No back button, no notifications to chase. Just your next set.'),
          h('p', { class: 'muted' }, 'To get out early you hold the lock for 5 seconds, then prove it is you. Music keeps playing.'),
          realLockGuide(),
          action,
          h('button', { class: 'btn btn-text', type: 'button', onclick: close }, 'Not now'),
        ];
      },
      { onClose: () => resolve(ready) },
    );
  });
}

export function openRealLockGuide() {
  openSheet((close) => {
    const guide = realLockGuide();
    guide.open = true;
    return [h('h2', {}, onIphone() ? 'How the lock works' : isNative() ? 'Close the back door' : 'A real lock'), guide, h('button', { class: 'btn btn-quiet', type: 'button', onclick: close }, 'Got it')];
  });
}

// --- the lock button -------------------------------------------------------

// Hold for 5 seconds while the ring fills, then face the unlock wall.
export function lockButton(onUnlocked) {
  const R = 25;
  const C = 2 * Math.PI * R;
  const ring = h('circle', { class: 'lock-ring', cx: 30, cy: 30, r: R, 'stroke-dasharray': C, 'stroke-dashoffset': C });
  const el = h('button', { class: 'lock-hold', type: 'button', 'aria-label': 'Locked. Hold for 5 seconds to unlock.' },
    h('svg', { viewBox: '0 0 60 60', class: 'lock-svg' }, h('circle', { class: 'lock-track', cx: 30, cy: 30, r: R }), ring),
    icon('lock', 22));

  let timer = null;
  const reset = () => {
    clearTimeout(timer);
    timer = null;
    el.classList.remove('holding');
    ring.style.transition = 'stroke-dashoffset .3s ease';
    ring.style.strokeDashoffset = C;
  };

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (timer) return;
    el.classList.add('holding');
    ring.style.transition = `stroke-dashoffset ${HOLD_MS}ms linear`;
    ring.style.strokeDashoffset = 0;
    timer = setTimeout(async () => {
      reset();
      navigator.vibrate?.(60);
      if (await requestUnlock()) onUnlocked();
    }, HOLD_MS);
  });
  const release = () => {
    if (!timer) return;
    reset();
    toast('Hold the lock for 5 seconds to unlock');
  };
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(type, release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

// --- the wall ---------------------------------------------------------------

// "Are you sure?" then fingerprint / PIN. Resolves true only if they get through.
export function requestUnlock() {
  return new Promise((resolve) => {
    let ok = false;
    openSheet(
      (close) => {
        const body = h('div', { class: 'wall' });
        const stay = () => close();
        const pass = () => {
          ok = true;
          close();
        };
        const stayBtn = (label = 'Back to my workout') => h('button', { class: 'btn btn-primary btn-big', type: 'button', onclick: stay }, label);

        const askPhrase = (note) => {
          const input = h('input', { class: 'text-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', placeholder: ESCAPE_PHRASE, 'aria-label': 'Type the sentence to unlock' });
          body.replaceChildren(
            h('h2', {}, 'Type it to leave'),
            note && h('p', { class: 'muted' }, note),
            h('p', {}, 'Type this sentence exactly:'),
            h('p', { class: 'phrase' }, ESCAPE_PHRASE),
            input,
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
              if (input.value.trim().toLowerCase() === ESCAPE_PHRASE.toLowerCase()) pass();
              else toast('Not quite. Or just go do your next set.');
            } }, 'Unlock'),
            stayBtn());
        };

        const askPin = (auth) => {
          const input = h('input', { class: 'pin-input', type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: '••••', autocomplete: 'off', 'aria-label': 'Your PIN' });
          body.replaceChildren(
            h('h2', {}, 'Enter your PIN'),
            input,
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
              if ((await hashPin(input.value)) === auth.hash) pass();
              else {
                input.value = '';
                toast('Wrong PIN');
              }
            } }, 'Unlock'),
            stayBtn());
          input.focus();
        };

        const askBiometric = async (auth) => {
          body.replaceChildren(h('h2', {}, 'Prove it is you'), h('p', { class: 'muted' }, 'Use your fingerprint, face or phone code.'), stayBtn());
          try {
            if (await verifyBiometric(auth.credId)) return pass();
          } catch {
            /* cancelled or failed: fall through */
          }
          body.replaceChildren(
            h('h2', {}, 'Still locked'),
            h('p', { class: 'muted' }, 'That did not go through.'),
            stayBtn(),
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => askBiometric(auth) }, 'Try again'),
            h('button', { class: 'btn btn-text', type: 'button', onclick: () => askPhrase('Fingerprint not working?') }, 'Unlock another way'));
        };

        const askDevice = async () => {
          body.replaceChildren(h('h2', {}, 'Prove it is you'), h('p', { class: 'muted' }, `Use ${unlockWith()}.`), stayBtn());
          if (await native.authenticate()) return pass();
          body.replaceChildren(
            h('h2', {}, 'Still locked'),
            h('p', { class: 'muted' }, 'That did not go through.'),
            stayBtn(),
            h('button', { class: 'btn btn-quiet', type: 'button', onclick: askDevice }, 'Try again'),
            h('button', { class: 'btn btn-text', type: 'button', onclick: () => askPhrase('Fingerprint not working?') }, 'Unlock another way'));
        };

        const authenticate = () => {
          const auth = state.settings.lockAuth;
          if (auth?.type === 'device' && isNative()) askDevice();
          else if (auth?.type === 'biometric') askBiometric(auth);
          else if (auth?.type === 'pin') askPin(auth);
          else askPhrase();
        };

        const left = state.session ? setsLeft(state.session) : 0;
        body.append(
          h('div', { class: 'wall-icon' }, icon('lock', 40)),
          h('h2', {}, 'Are you sure you want to disturb your valuable gym time?'),
          h('p', { class: 'muted' }, left > 0 ? `${left} ${left === 1 ? 'set' : 'sets'} to go. Whatever it is can wait.` : 'Whatever it is can wait.'),
          stayBtn(),
          h('button', { class: 'btn btn-text', type: 'button', onclick: authenticate }, 'Unlock anyway'));
        return body;
      },
      { dismissable: false, full: true, onClose: () => resolve(ok) },
    );
  });
}

// --- welcome back -----------------------------------------------------------

export function showWelcomeBack(awayMs) {
  openSheet(
    (close) =>
      h('div', { class: 'wall' },
        h('div', { class: 'wall-icon' }, icon('lock', 40)),
        h('h2', {}, `You were gone for ${clock(awayMs / 1000)}.`),
        h('p', { class: 'muted' }, 'Locked mode noticed. Your next set is waiting.'),
        h('button', { class: 'btn btn-primary btn-big', type: 'button', onclick: close }, 'Back to it')),
    { dismissable: false, full: true },
  );
}
