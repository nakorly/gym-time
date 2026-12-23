# Gym Time for iPhone

The iPhone app is the same app as Android (`../www/`), wrapped by Capacitor,
with `App/App/GymTimePlugin.swift` doing the things only the phone can do.

**This project has never been compiled.** It was generated and written on
Linux, where Xcode does not exist. The first build on a Mac will probably
need a fix or two; the likely ones are listed at the bottom. Send the exact
Xcode error text and they are quick to sort out.

## What you need

- A Mac with **Xcode 26 or newer** (free from the Mac App Store). Capacitor 8
  asks for it; older Xcodes may fail while loading the Capacitor package.
- **Node.js 22 or newer** on the Mac (nodejs.org). With Node 20 the `npx cap`
  commands stop with "The Capacitor CLI requires NodeJS >=22.0.0".
- An iPhone on **iOS 16 or newer** and a cable. (The app installs on iOS 15,
  but blocking other apps needs iOS 16.)
- A **paid Apple Developer account** ($99 a year). A free Apple ID can run
  the app on your own phone for 7 days at a time, but cannot use the
  permission that blocks other apps; see "Without a paid account" below.

## Build and run

```bash
git clone https://github.com/nakorly/gym-time.git
cd gym-time
npm install
npx cap sync ios       # copies www/ into the iOS project
npx cap open ios       # opens Xcode
```

In Xcode:

1. Wait for "Resolving package graph" to finish (it downloads Capacitor
   itself; needs internet the first time).
2. Click **App** at the top of the left sidebar, then the **App** target,
   then the **Signing & Capabilities** tab.
3. Tick **Automatically manage signing** and choose your **Team**.
4. Check that a **Family Controls** capability is listed. If it is not,
   press **+ Capability** and add "Family Controls".
5. Plug in the iPhone, pick it in the device menu at the top, press **Run**
   (the play button). The first time, the phone asks you to trust the
   computer, and to turn on Developer Mode under Settings → Privacy &
   Security.

After changing anything in `www/`, run `npx cap sync ios` again and press Run.

**Only want to know if it compiles?** Skip steps 2 to 5: pick any iPhone
simulator in the device menu and press Run. A simulator needs no Team and no
paid account. Blocking apps, Face ID and the music buttons do not really work
there, but every Swift error shows up.

## What the phone does differently from Android

| | iPhone | Android |
| --- | --- | --- |
| Locked mode | Screen Time: every other app shows a "restricted" screen | The phone is pinned to Gym Time |
| First time | iOS asks to allow Screen Time access for Gym Time | Android asks to confirm the pin (every time) |
| Unlock | Face ID, Touch ID or passcode | Fingerprint, face or phone PIN |
| Music buttons | **Apple Music only** | Any music app |
| Song title | After allowing Apple Music access | After allowing notification access |

Apple gives apps no way to press play/pause in another company's app, so
controlling Spotify on iPhone needs Spotify's own SDK (see the roadmap).
Music from any app keeps playing while locked.

If the lock ever gets stuck on (for example the app was deleted mid-workout),
turn it off in the phone's Settings → Screen Time → Apps With Screen Time
Access → Gym Time.

## The Family Controls permission

Blocking other apps uses Apple's Family Controls entitlement
(`App/App/App.entitlements`).

- **Running from Xcode on your own phone**: works with any paid developer
  account, straight away.
- **TestFlight and the App Store**: Apple must approve the entitlement for
  distribution first. Request it from your developer account (search
  "Family Controls distribution entitlement request"). Approval is manual and
  can take weeks, so ask early. Until then, archive/upload builds will fail
  to sign.

### Without a paid account

A free Apple ID cannot sign with Family Controls, and Xcode will refuse to
build. To try the rest of the app anyway: in **Build Settings**, search for
"Code Signing Entitlements" and clear the value (`App/App.entitlements`).
Everything works except the block; the app shows "Not pinned yet".

## Files

```
App/App/GymTimePlugin.swift      pinning, Face ID, music, backup sharing
App/App/MainViewController.swift registers the plugin with Capacitor
App/App/SceneDelegate.swift      starts the app with MainViewController
App/App/Info.plist               name, portrait only, permission texts
App/App/App.entitlements         the Family Controls permission
App/App/Assets.xcassets          icon and launch image (node tools/make-ios-icon.mjs)
App/CapApp-SPM/                  managed by Capacitor; do not edit
```

The plugin is registered the way Capacitor 8 does it for app-local plugins:
`MainViewController` subclasses `CAPBridgeViewController` and calls
`bridge?.registerPluginInstance(GymTimePlugin())` in `capacitorDidLoad()`.
The plugin class conforms to `CAPBridgedPlugin` (`identifier`, `jsName`,
`pluginMethods`), copied from Capacitor's own built-in plugins.

## Most likely to need fixing on the first build

0. **Red `public`, `capacitor.config.json` or `config.xml` in the sidebar**
   ("Build input file cannot be found"): `npx cap sync ios` has not been run
   yet. Those three are made by that command and are not in git.
   **"No such module 'Capacitor'"**: the package download has not finished or
   failed; use File → Packages → Resolve Package Versions.
1. **Signing with Family Controls.** "Provisioning profile doesn't include
   the com.apple.developer.family-controls entitlement": add the capability
   in Signing & Capabilities (step 4). "Personal development teams ... do not
   support the Family Controls (Development) capability": that is a free
   Apple ID; see "Without a paid account".
2. **`store.shield.applicationCategories = .all()`** in `pin`. If Swift
   cannot infer the type, write
   `ShieldSettings.ActivityCategoryPolicy<Application>.all()` (and
   `<WebDomain>` on the next line).
3. **`requestAuthorization(for: .individual)`** needs iOS 16; it is wrapped in
   `if #available(iOS 16.0, *)`. If the compiler still complains, raise the
   project's "iOS Deployment Target" from 15.0 to 16.0.
4. **Swift 6 / strict concurrency warnings** around `Task { @MainActor in ... }`
   or capturing `call` in closures. The project is set to Swift 5, where
   these are at most warnings.
5. **The project file.** `GymTimePlugin.swift`, `MainViewController.swift`
   and `App.entitlements` were added to `App.xcodeproj` by hand. If Xcode
   shows any of them in red or says "Cannot find 'MainViewController' in
   scope", delete the red entry and drag the file from Finder into the App
   group (tick "Add to target: App").
6. **Music buttons do nothing.** They need Apple Music access (iOS asks the
   first time) and something queued in the Music app.
7. **Edges of the screen.** If content sits under the notch or home bar, tell
   me; it is a CSS fix in `www/`, not a Swift one.

## Check on a real phone after the first locked workout

These compile fine either way; only an iPhone can show whether they behave.

1. **Gym Time itself stays usable while locked.** `pin` blocks every app
   category. Apple is meant to leave the app that set the block alone; if
   Gym Time shows the "restricted" screen too, or its own screen goes blank,
   tell me.
2. **Music keeps playing** in Spotify or Apple Music once they are blocked.
3. **Pressing play/pause while Spotify is playing.** The buttons only drive
   Apple Music, so this may start Apple Music instead of pausing Spotify.
4. **The song title** only appears after the first press of a music button,
   because that is when iOS asks for Apple Music access.
