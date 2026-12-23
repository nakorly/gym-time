// Signing in, and the account part of Settings.
// Sign-in is an email address and the 6-digit code sent to it. No password.

import { h, icon, openSheet, toggle, toast, chooseSheet } from '../dom.js';
import { refresh } from '../nav.js';
import { state, save } from '../store.js';
import { cloud } from '../cloud.js';
import { restoreIfNeeded, signedIn, syncNow } from '../sync.js';
import { niceDate } from '../format.js';

const USERNAME = /^[a-z0-9_]{3,20}$/;

// Runs an async action from a button: disables it, shows errors as a toast.
const busy = (btn, action) => async () => {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    await action();
  } catch (err) {
    toast(err.message || 'Something went wrong.');
  } finally {
    btn.disabled = false;
  }
};

// The account holds a copy and so does this phone: which one stays? Asked at
// sign-in, and again at the next launch if it was left unanswered (or if
// another phone has saved in the meantime). Until it is answered, this phone
// does not write over the account's copy.
export async function settleRestore() {
  try {
    await restoreIfNeeded((savedAt) =>
      chooseSheet({
        title: 'You have a saved copy',
        body: `Your account has workouts saved ${niceDate(savedAt).toLowerCase()}. Which do you want on this phone?`,
        options: [
          { label: 'Use my saved copy', value: true, kind: 'btn-primary' },
          { label: 'Keep what is on this phone', value: false },
        ],
      }),
    );
  } catch {
    /* no signal: the question waits for the next launch */
  }
}

// Resolves true once the user is signed in with a username.
export function openSignIn() {
  return new Promise((resolve) => {
    openSheet(
      (close) => {
        const body = h('div', { class: 'stack' });
        let email = '';

        const finish = async (profile) => {
          // A different account from the one this phone last synced with:
          // nothing here has reached it yet.
          if (state.backedUpFor !== email) {
            for (const entry of state.history) {
              delete entry.synced;
              delete entry.syncFailed;
            }
            state.backedUpAt = 0;
            state.backupStamp = null;
          }
          state.account = { email, username: profile.username, sharing: profile.sharing };
          save({ quiet: true });
          body.replaceChildren(h('h2', {}, 'Getting your workouts…'));
          await settleRestore();
          syncNow();
          close();
          toast(`Signed in as @${profile.username}`);
        };

        const askUsername = () => {
          let sharing = true;
          const input = h('input', { class: 'text-input', id: 'signin-username', type: 'text', placeholder: 'username', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', maxlength: 20, 'aria-label': 'Username' });
          const share = toggle(true, () => {
            sharing = !sharing;
            share.classList.toggle('on', sharing);
            share.setAttribute('aria-checked', String(sharing));
          }, 'Share my workouts');
          const go = h('button', { class: 'btn btn-primary', type: 'button' }, 'Done');
          go.addEventListener('click', busy(go, async () => {
            const username = input.value.trim().replace(/^@/, '').toLowerCase();
            if (!USERNAME.test(username)) return toast('Use 3 to 20 letters, numbers or underscores.');
            await cloud.createProfile(username, sharing);
            await finish({ username, sharing });
          }));
          body.replaceChildren(
            h('h2', {}, 'Pick a username'),
            h('p', { class: 'muted' }, 'This is how friends find you and how you appear on leaderboards.'),
            input,
            h('div', { class: 'card setting' },
              h('span', { class: 'row-main' }, h('strong', {}, 'Share my workouts'), h('small', {}, 'People who follow you see your workouts, and your best lifts count on leaderboards. You can switch this off any time.')),
              share),
            go);
          input.focus();
        };

        const askCode = () => {
          const input = h('input', { class: 'pin-input', id: 'signin-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '••••••', 'aria-label': 'The 6-digit code' });
          const go = h('button', { class: 'btn btn-primary', type: 'button' }, 'Sign in');
          const submit = busy(go, async () => {
            const code = input.value.replace(/\D/g, '');
            if (code.length !== 6) return toast('Enter the 6 digits from the email.');
            await cloud.verifyCode(email, code);
            const profile = await cloud.profile();
            if (profile) await finish(profile);
            else askUsername();
          });
          go.addEventListener('click', submit);
          input.addEventListener('input', () => input.value.replace(/\D/g, '').length === 6 && submit());
          const again = h('button', { class: 'btn btn-text', type: 'button' }, 'Send a new code');
          again.addEventListener('click', busy(again, async () => {
            await cloud.sendCode(email);
            toast('New code sent');
          }));
          body.replaceChildren(
            h('h2', {}, 'Check your email'),
            h('p', { class: 'muted' }, 'We sent a 6-digit code to ', h('strong', {}, email), '.'),
            input, go, again);
          input.focus();
        };

        const askEmail = () => {
          const input = h('input', { class: 'text-input', id: 'signin-email', type: 'email', inputmode: 'email', placeholder: 'you@example.com', autocapitalize: 'off', autocomplete: 'email', 'aria-label': 'Email address' });
          const go = h('button', { class: 'btn btn-primary', type: 'button' }, 'Email me a code');
          const submit = busy(go, async () => {
            email = input.value.trim().toLowerCase();
            if (!/^\S+@\S+\.\S+$/.test(email)) return toast('That does not look like an email address.');
            await cloud.sendCode(email);
            askCode();
          });
          go.addEventListener('click', submit);
          input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
          body.replaceChildren(
            h('div', { class: 'sheet-icon' }, icon('cloud', 28)),
            h('h2', {}, 'Sign in'),
            h('p', { class: 'muted' }, 'Back up your workouts, see what friends lifted, and find your place on the leaderboards. No password: we email you a code.'),
            input, go,
            h('a', { class: 'hint center', href: 'privacy.html', target: '_blank', rel: 'noopener' }, 'What we store and why'));
          input.focus();
        };

        askEmail();
        return body;
      },
      { onClose: () => resolve(signedIn()) },
    );
  });
}

// The "Account" block at the top of Settings.
export function accountSection() {
  const section = (...kids) => h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, 'Account')), ...kids);

  if (!signedIn()) {
    return section(
      h('div', { class: 'card stack' },
        h('p', {}, 'Back up your workouts and share them with friends.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
          await openSignIn();
          refresh();
        } }, 'Sign in')));
  }

  const account = state.account;
  const share = toggle(account.sharing, async () => {
    const next = !account.sharing;
    try {
      await cloud.setSharing(next);
      account.sharing = next;
      save({ quiet: true });
      refresh();
    } catch (err) {
      toast(err.message);
    }
  }, 'Share my workouts');

  const signOut = async () => {
    await syncNow(); // last chance to save what is on the phone
    await cloud.signOut().catch(() => {});
    state.account = null;
    save({ quiet: true });
    refresh();
  };

  const remove = async () => {
    const yes = await chooseSheet({
      title: 'Delete your account?',
      body: 'Your username, saved copy and shared workouts are removed from our servers for good. What is on this phone stays.',
      options: [{ label: 'Delete my account', value: true, kind: 'btn-danger' }, { label: 'Keep it', value: false }],
    });
    if (!yes) return;
    try {
      await syncNow(); // let anything in flight land first, so nothing is marked as saved afterwards
      await cloud.deleteAccount();
      state.account = null;
      state.backedUpAt = 0;
      state.backupStamp = null;
      state.restorePending = false;
      state.backedUpFor = null;
      for (const entry of state.history) delete entry.synced;
      save({ quiet: true });
      toast('Account deleted');
      refresh();
    } catch (err) {
      toast(err.message);
    }
  };

  const backedUp = state.backedUpAt
    ? state.changedAt > state.backedUpAt ? 'Changes waiting to be saved' : `Saved ${niceDate(state.backedUpAt).toLowerCase()}`
    : 'Not saved yet';

  return section(
    h('div', { class: 'card rows' },
      h('div', { class: 'row row-static' }, h('span', { class: 'row-main' }, h('strong', {}, `@${account.username}`), h('small', {}, account.email))),
      h('div', { class: 'row row-static' }, h('span', { class: 'row-main' }, h('strong', {}, 'Share my workouts'), h('small', {}, 'Followers see your workouts; your best lifts count on leaderboards.')), share),
      h('button', { class: 'row', type: 'button', onclick: async () => {
        toast((await syncNow()) === 'ok' ? 'Saved to your account' : 'Could not reach the server. It will retry.');
        refresh();
      } }, h('span', { class: 'row-main' }, h('strong', {}, 'Back up now'), h('small', {}, backedUp)), icon('cloud', 18))),
    h('div', { class: 'split' },
      h('button', { class: 'btn btn-quiet', type: 'button', onclick: signOut }, 'Sign out'),
      h('button', { class: 'btn btn-text danger-text', type: 'button', onclick: remove }, 'Delete account')));
}
