# Releasing Gym Time on Google Play

Written for someone who has never shipped an Android app. Run commands from
the `gym-time` folder unless it says otherwise.

There are two kinds of build:

| Build | Signed with | For |
| --- | --- | --- |
| **Debug** (`npm run android`) | `app/debug.keystore`, a public test key kept in the repo | Installing on your own phone |
| **Release** (`./gradlew bundleRelease`) | **Your private upload key**, which you create below | The Play Store |

## 1. Create your upload key (once)

This is the key that proves an update really comes from you.

```bash
mkdir -p ~/keys
keytool -genkeypair -v -keystore ~/keys/gym-time-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

It asks you to invent a password and for your name and country. `keytool`
comes with Java, which you already have if the app builds.

**Keep this file outside the repo, and back it up** (password manager, or an
encrypted drive) together with its password.

- If you lose the key, you cannot publish updates with it. With Play App
  Signing (the default for new apps, see step 5) Google can reset a lost
  upload key after you prove who you are, so it is recoverable, but slow.
- If someone else gets the key and the password, they can sign builds that
  look like yours. Never commit it, never send it in chat or email.

## 2. Tell the build where the key is (once per computer)

Create the file `android/keystore.properties` with these four lines:

```properties
storeFile=/Users/you/keys/gym-time-upload.jks
storePassword=the password you invented
keyAlias=upload
keyPassword=the password you invented
```

Use the full path to the key file. `keystore.properties` and `*.jks` are in
`.gitignore`, so git will not pick them up. If the file is missing, everything
still builds; the release build is just left unsigned.

## 3. Set the version

Every upload to Play needs a higher number than the last one. In
`android/app/build.gradle`:

```gradle
versionCode 3          // a whole number; add 1 for every upload, never reuse one
versionName "0.3.0"    // what people see; any text you like
```

## 4. Build the release

```bash
npx cap sync android        # copy the latest www/ into the Android project
cd android
./gradlew bundleRelease
```

The file to upload is:

```
android/app/build/outputs/bundle/release/app-release.aab
```

(`.aab` is the format Play asks for. If you want an installable file to test
the release build on a phone first, run `./gradlew assembleRelease`; it lands
in `android/app/build/outputs/apk/release/app-release.apk`.)

To check which key signed it:

```bash
jarsigner -verify -verbose -certs app/build/outputs/bundle/release/app-release.aab | grep "Signed by"
```

## 5. Play Console, step by step

The exact screens and numbers change often. Where a number appears below,
**check the current rule in Play Console before relying on it.**

1. **Open a developer account** at play.google.com/console. One-time fee
   (25 USD at the time of writing) and identity verification, which can take
   several days.
2. **Create app.** Name: Gym Time. Type: App. Free. Accept **Play App
   Signing** when offered: Google then holds the final signing key, and yours
   is only the "upload key", which is what makes a lost key recoverable.
3. **Start with Internal testing.** Create a release, upload the `.aab`, add
   your own Google account as a tester, and install it from the link Play
   gives you. This works within minutes and has no review wait.
4. **Closed testing.** New *personal* developer accounts must run a closed
   test before they are allowed to publish publicly. At the time of writing
   this was at least 12 testers opted in for 14 days in a row. **Re-check
   both numbers**; Google has already changed them once. Accounts registered
   as an organisation are exempt.
5. **Fill in the "App content" forms** (answers for this app below).
6. **Store listing.** Text is in `STORE-LISTING.md`. You also need a 512 px
   icon (`www/icons/icon-512.png`), a 1024 x 500 feature graphic, and at
   least 2 phone screenshots.
7. **Apply for production** once the closed test requirement is met, then
   roll out.

### App content answers that match this app

- **Privacy policy:** the public link to `www/privacy.html` once it is hosted.
  Its contact is
  the project's GitHub issues page; Play also asks for a contact email, which
  is entered in the Play Console and shown on the store page.
- **Ads:** No.
- **App access:** all features work without signing in. (Once accounts exist:
  still true; sign-in is optional.)
- **Content rating:** fill in the questionnaire; nothing in the app is
  sensitive. If the friends feed ships, answer "yes" to users interacting or
  sharing content.
- **Target audience:** 18 and over is the simplest honest answer. Choosing
  under-13 brings a much stricter set of rules.
- **Data safety form:**
  - *Today (no accounts):* the app collects no data and shares no data.
    Everything stays on the phone.
  - *Once accounts ship:* collected = email address (account management),
    user ID / username (account management, app functionality), and fitness
    information, i.e. the workouts a user chooses to sync or share (app
    functionality), and videos, only if a user attaches one as proof of a lift
    (app functionality). Not shared with third parties in Play's sense (a hosting
    provider acting for you is a "service provider", not sharing). Data is
    encrypted in transit. Users can request deletion. **Update this form in
    the same release that turns accounts on**; a mismatch gets apps removed.
- **Health apps declaration:** Play asks fitness apps to declare their health
  features. Pick activity and fitness (workout tracking). It is not a medical
  app.
- **Target API level:** Play requires new apps and updates to target a recent
  Android version and raises that bar every year. The project targets API 36
  (`targetSdkVersion` in `android/variables.gradle`). Check the current
  requirement before each release.

### The permission Play will ask about: notification access

The app declares a notification listener service (`NowPlayingService`). Its
only purpose is the optional **Show the song title** setting: Android will not
tell an app which track is playing unless the user grants "notification
access". The service is empty; the app never reads, stores or sends
notification contents, and the feature is off until the user turns it on in
the phone's settings.

Play treats this as a sensitive permission, so expect to:

- explain exactly that in the permissions declaration, and
- show the feature in a short screen recording if a reviewer asks.

If a reviewer rejects it, the clean fallback is to remove the feature: delete
`NowPlayingService.java`, its `<service>` block in `AndroidManifest.xml`, and
the "Show the song title" row in settings. The play/pause/next buttons do not
need this permission and keep working.

Other things a reviewer may ask about:

- **Biometrics** (`USE_BIOMETRIC`): used only to confirm it is you when
  leaving locked mode. The check is done by Android; the app gets a yes or no.
- **Screen pinning:** the app pins itself only after the user turns on locked
  mode and taps GO, Android shows its own confirmation every time, and the
  user can always leave with Android's own unpin gesture.

## 6. Every release after the first

1. Raise `versionCode` (and `versionName`).
2. `npx cap sync android && cd android && ./gradlew bundleRelease`
3. Upload the new `.aab` to a testing track, try it, then promote it.
