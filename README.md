# Gym Time

A gym app with one idea: **you plan before the gym, and only tap at the gym.**

Open it, it asks "Is it gym time?", you say yes, it shows today's workout, you
hit GO. From then on the screen is one big button per set. Tap it when the set
is done. That is the whole app.

It ships two ways from the same code:

- **Android app** (`android/`): the real thing. Pins the phone in locked mode,
  unlocks with your fingerprint, and has music buttons on the workout screen.
- **Web app** (`www/`): runs in any browser and installs to the home screen.
  Same app, but a browser cannot pin the phone or control music.

Everything is stored on the phone. An account is optional; signing in adds
cloud backup, a friends feed and leaderboards (see "Accounts and friends").

Try it: <https://nakorly.github.io/gym-time/>

## What it does

**Three ways to set up your week**

- **Give me a plan**: five ready-made routines (Push/Pull/Legs, Full body,
  Upper/Lower, Four-day split, Two-day starter).
- **I know my days**: add your own workouts, say how often and which days you
  can go, and the app lays them out so every muscle gets the most rest before
  it is trained again. It knows that a chest day also tires your triceps.
- **I have an exact schedule**: put each workout on its day by hand. You can
  type exercises in or paste a list (`Squat 3x10 60kg`, one per line).

Every workout you create, whichever way, is also a template you can pick on
any day.

**Gym day**

1. "Is it gym time?" → **Yes**
2. Today's workout from your plan, with a short preview. No plan today? You get
   the next one up, or your list of workouts to pick from.
3. Choose your time (60 min by default, ±15) and hit **GO**.
4. One exercise, one big button: `SQUAT, set 1 of 3, 20 × 20 kg`. Tap when
   done. Change the reps or weight first if you did something different. The
   weight you used is remembered for next time.

**Small things that make it pleasant**

- The big button shows a dot per set, and after each set doubles as a rest
  clock that only counts up.
- For barbell lifts, the plates for each side of the bar are worked out for
  you ("Each side of the bar: 25 + 1.25").
- Finishing a workout gets a burst of confetti and a summary picture you can
  share. Home shows how the week is going and how many weeks in a row you
  have trained; History has a five-week calendar.
- Light and dark themes (following the phone, or your choice), screens that
  slide in the direction you are moving, sheets you can drag away, swipe in
  from the left edge to go back, and a light buzz on the taps that matter.
- The preview names the muscles a workout hits hardest, and the finish
  screen tells you what is next on the plan.
- Checked with an automated accessibility audit on every main screen in both
  themes (`npm run test:a11y`).

**Getting stronger**

- When you finished every planned set last time, the first set of that
  exercise offers the next weight up ("Go up to 62.5 kg?"). One tap, or
  ignore it.
- History → Progress shows each exercise's heaviest set per workout as a
  small trend line, with how far you have come since you started.

**The progress bar**

The bar fills with the work you have done; the white marker is the clock. Bar
ahead of the marker means you will finish in time. It is not linear: later sets
of an exercise count for more time than early ones, big leg and back lifts
count for more than curls, and the end of a workout runs slower than the
start. After you have done an exercise a few times it uses your own timings.
It never beeps or hurries you. It just says "Right on pace" or "About 4 min
over at this pace".

**Locked mode (opt-in)**

Switch it on before GO. To get out early you hold the lock for 5 seconds while
a ring fills, face "Are you sure you want to disturb your valuable gym time?",
then prove it is you.

| | Android app | Web app |
| --- | --- | --- |
| Other apps | Blocked: the phone is pinned to Gym Time | Not blocked (a browser cannot) |
| Notifications | Hidden while pinned | Not hidden |
| Unlock with | Fingerprint, face or phone PIN | Fingerprint via passkey, or an app PIN |
| If you leave anyway | Android's unpin gesture is noticed and reported | Leaving the app is noticed and reported |

On Android, GO asks the system to pin the app and Android shows its own
confirmation ("Got it"). Android also keeps its own way out of any pinned app
(hold Back + Overview, or swipe up and hold), and normally locks the phone
when that is used, so the way out still needs your PIN. Check once that
Settings → Security → App pinning → **Ask for PIN before unpinning** is on;
the app has a shortcut to that screen. For the same reason the phone locks
itself when a locked workout ends: the app stays pinned through the summary
screen and lets go when you tap Finish.

**Reminders (installed app)**

Switch on "Ask me on gym days" in Settings and pick a time. On the days your
plan has a workout, the phone itself asks "Is it gym time?". Change the plan
and the reminders follow.

**Music (Android app)**

Previous, play/pause and next sit on the workout screen and work with whatever
is playing: Spotify, YouTube Music, a podcast app. They behave like headphone
buttons, so no account or setup is needed. Optionally, Settings → "Show the
song title" lets the app display the current track (Android calls the
permission "notification access"; the app only uses it to read what is
playing). "Start my music first" on the GO screen opens your music app.

**Accounts and friends (optional, off until a backend is connected)**

Sign in with your email and a 6-digit code; no password. From then on:

- **Backup.** Your plan, workouts, history and remembered weights are copied
  to your account in the background. Sign in on a new phone and it all comes
  back.
- **Friends feed.** Follow people by username and see what they actually did:
  the workout, sets, total weight moved, heaviest lifts, and whether they
  stayed locked in. One tap gives kudos.
- **Profiles.** Tap anyone's name for their best lift in every exercise and
  what they did lately. See who follows you and follow back.
- **Blocking.** Block someone and the two of you disappear from each other
  everywhere; they are not told.
- **Leaderboards.** Pick an exercise and see the heaviest set each person has
  logged, among friends or everyone. Pounds and kilograms are converted for
  whoever is looking.
- **Video proof for the big ones.** Among friends every lift is trusted. On
  the Everyone board, a lift above the exercise's proof line (roughly where
  a strong lifter tops out: 200 kg squat, 140 kg bench...) only counts once
  you attach a video of it. Anyone can watch it and report one that does not
  show the lift. Referees (you, and anyone you appoint) approve or reject
  videos from inside the app.
- **Film it right there.** When the set you are about to do is above the
  line, the workout screen offers to film it: prop the phone up, tap Start,
  walk to the bar. It works in locked mode, records picture only, and
  attaches itself to the lift when the workout is saved. You can also add a
  video from your gallery afterwards.
- **Your call.** One switch stops sharing at once; "Delete account" removes
  everything from the server.

This needs a Supabase project. Until its address is put in
`www/js/config.js` none of it appears and the app stays fully offline. Setup
is in [backend/README.md](backend/README.md).

## Run it

```bash
npm install        # once
npm start          # the web app at http://localhost:5173
npm test           # logic tests (planner, pace, sessions), plain Node
npm run test:e2e   # whole-app walkthroughs in a phone-sized browser (needs Playwright)
npm run test:backend   # accounts, feed, leaderboards against a local backend (needs Docker)
```

The web app has no build step: `www/` is plain HTML, CSS and JavaScript.

## Get the Android app

On an Android phone, open
<https://github.com/nakorly/gym-time/releases/download/android-latest/gym-time.apk>
and install the file. That address always has the newest build.

## Build the Android app yourself

Needs JDK 21 and the Android SDK (platform 36). Then:

```bash
npm run android    # copies www/ into the app and builds it
# -> android/app/build/outputs/apk/debug/app-debug.apk
```

Copy that file to the phone and open it to install (Android will ask you to
allow installing from that source once). Later builds install over the old one
and keep your data, because test builds are signed with the key in
`android/app/debug.keystore`. That key is deliberately not secret; a Play
Store release needs its own private key.

To open the project in Android Studio instead: `npx cap open android`.
Publishing to the Play Store: [android/RELEASE.md](android/RELEASE.md).

## The iPhone app

`ios/` holds the Xcode project and a Swift version of the phone features. It
was written on Linux and has **never been compiled**; it needs a Mac. Steps
and the likely first-build fixes are in [ios/README.md](ios/README.md).

## Put the web app on a phone

The web app is published with GitHub Pages at
<https://nakorly.github.io/gym-time/>. The workflow in
`.github/workflows/pages.yml` publishes the `www` folder whenever it changes
on the default branch, after running the logic tests. It needs Pages switched
on once: Settings → Pages → Source: **GitHub Actions**.

A second workflow (`android.yml`) builds the Android app the same
way and attaches the install file to the run, so a fresh build never depends
on anyone's computer.

Any other static host works too (Netlify, Cloudflare Pages): serve `www/`
over **https**. Then *Install app* in Chrome, or Share → *Add to Home
Screen* in Safari.

## How it is put together

```
www/                    the app itself (also what the web version serves)
  index.html
  css/styles.css        all styling (light and dark)
  js/
    app.js              starts everything
    nav.js              moving between screens, back button
    store.js            saving to the phone (the only file that touches storage)
    library.js          exercises, muscle groups, ready-made plans, list parser
    planner.js          spaces workouts across the week; picks today's workout
    pace.js             the progress bar's brain
    session.js          a workout in progress: sets, undo, skip, finish
    lock.js             locked mode: screen on, pinning or full screen
    native.js           the bridge to the phone (does nothing in a browser)
    config.js           where the backend lives (empty = offline-only app)
    cloud.js            every request the app makes to the backend
    sync.js             background backup and upload of finished workouts
    progress.js         per-exercise trends and the "go heavier" rule
    reminders.js        "Is it gym time?" notifications on planned days
    sharecard.js        draws the shareable picture of a finished workout
    confetti.js         the celebration
    clips.js            videos filmed mid-workout, kept until they upload
    views/              one file per screen
  privacy.html          the privacy policy
  vendor/supabase.js    Supabase's client library (MIT)
backend/
  schema.sql            the whole backend: tables, privacy rules, functions
  supabase/             settings for running a copy on your own computer
ios/                    the iPhone app (Capacitor, not yet compiled)
  App/App/GymTimePlugin.swift
android/                the Android app (Capacitor)
  app/src/main/java/com/nakorly/gymtime/
    GymTimePlugin.java  pinning, fingerprint, music keys, backup sharing
    NowPlayingService.java  lets the user allow "show the song title"
    MainActivity.java   back button (asks the web app what "back" means)
tests/                  core.test.mjs (logic), e2e.mjs (web walkthrough),
                        a11y.mjs (accessibility audit of every main screen),
                        native.e2e.mjs (Android behaviour against a fake phone),
                        backend.test.mjs + cloud.e2e.mjs (real local backend)
tools/                  local server, icon generator
```

## Roadmap

Roughly in this order:

1. **Connect the backend** (waiting on a Supabase project).
2. **First run on real phones.** Android has not been on a device yet; iOS
   has not been compiled yet.
3. **More social.** Comments on a workout, gym or group leaderboards, follow
   requests for private accounts, notifications.
4. **Fairer leaderboards.** Proof lines by bodyweight and sex instead of one
   number per exercise.
5. **Pick a playlist inside the app.** Needs the Spotify SDK: a Spotify
   developer app (Client ID) and, for full playback control, Spotify Premium.
6. **Store releases.** Play Store (android/RELEASE.md) and App Store, which
   needs Apple's approval of the Family Controls entitlement.
7. **A lock with no way out.** Android "device owner" mode makes pinning
   silent and removes the system unpin gesture, but it has to be set up over
   USB on a phone with no accounts, so it is not for everyday phones.
8. **Strict mode.** Timed sets and rests with sound.
9. **Schedule specific dates**, not just a repeating week.
10. **Smarter merging** when two phones on one account both change the plan
   (today the newest copy wins).

## Credits

Display typeface: [Big Shoulders Display](https://fonts.google.com/specimen/Big+Shoulders+Display),
SIL Open Font License (see `www/fonts/`). Backend client: supabase-js, MIT
(see `www/vendor/`).
