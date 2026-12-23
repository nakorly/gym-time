import AVFoundation
import Capacitor
import Foundation
import LocalAuthentication
import MediaPlayer
import UIKit

#if canImport(FamilyControls)
import FamilyControls
import ManagedSettings
#endif

/**
 Everything Gym Time needs from the phone that a web page cannot do.
 The iPhone twin of android/.../GymTimePlugin.java: same method names, same
 answers, so the web side (www/js/native.js) does not care which phone it is on.

  - pin / unpin: Apple's Screen Time API. While pinned, every other app shows
    a "restricted" shield instead of opening.
  - authenticate: Face ID, Touch ID or the phone's passcode.
  - media: play, pause and skip. On iPhone this controls Apple Music only;
    Apple gives apps no way to press another app's buttons (Spotify needs its
    own SDK).
  - keepAwake: stop the screen from dimming mid-workout.
  - shareFile: hand a backup file to another app (Files, Mail, ...).

 NOTE: written on a computer that cannot compile Swift. See ios/README.md for
 the places most likely to need a fix on first build.
 */
@objc(GymTimePlugin)
public class GymTimePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GymTimePlugin"
    public let jsName = "GymTime"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unpin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openPinSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "media", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openMusicApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openNowPlayingSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise)
    ]

    // ---------------------------------------------------------------- status

    /// One cheap call the workout screen polls: are we pinned, what is playing.
    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var out: [String: Any] = [
                "pinned": self.pinned,
                "canAuthenticate": self.canAuthenticate(),
                "nowPlayingAccess": self.hasMusicAccess,
                // True for any app's music (Spotify included), even though we can only control Apple Music.
                "playing": AVAudioSession.sharedInstance().isOtherAudioPlaying
            ]
            if self.hasMusicAccess {
                let player = MPMusicPlayerController.systemMusicPlayer
                if player.playbackState == .playing { out["playing"] = true }
                if let item = player.nowPlayingItem {
                    if let title = item.title { out["title"] = title }
                    if let artist = item.artist { out["artist"] = artist }
                }
            }
            call.resolve(out)
        }
    }

    // --------------------------------------------------------------- pinning

    private let pinnedKey = "gymtime.pinned"

    /// The shield outlives the app being closed, so remember it on disk too.
    private var pinned: Bool {
        get { UserDefaults.standard.bool(forKey: pinnedKey) }
        set { UserDefaults.standard.set(newValue, forKey: pinnedKey) }
    }

    /**
     Blocks every other app. The first time, iOS asks the user to allow Screen
     Time access for Gym Time. If they say no (or this build lacks the Family
     Controls permission from Apple), nothing is blocked and status().pinned
     stays false; the app then shows "Not pinned yet".
     */
    @objc func pin(_ call: CAPPluginCall) {
        #if canImport(FamilyControls)
        if #available(iOS 16.0, *) {
            Task { @MainActor in
                do {
                    try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
                    let store = ManagedSettingsStore()
                    store.shield.applicationCategories = .all()
                    store.shield.webDomainCategories = .all()
                    self.pinned = true
                } catch {
                    self.pinned = false
                }
                call.resolve()
            }
            return
        }
        #endif
        call.resolve()
    }

    @objc func unpin(_ call: CAPPluginCall) {
        #if canImport(FamilyControls)
        if #available(iOS 16.0, *) {
            let store = ManagedSettingsStore()
            store.shield.applicationCategories = nil
            store.shield.webDomainCategories = nil
        }
        #endif
        pinned = false
        call.resolve()
    }

    /// iPhones have no "unpin gesture" to close off; this just opens the app's page in Settings.
    @objc func openPinSettings(_ call: CAPPluginCall) {
        openAppSettings(call)
    }

    // ---------------------------------------------------------------- screen

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? true
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    // ----------------------------------------------------------------- touch

    /// kind: "light" for an ordinary tap, "success" for a finished set.
    @objc func haptic(_ call: CAPPluginCall) {
        let success = call.getString("kind") == "success"
        DispatchQueue.main.async {
            if success {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            call.resolve()
        }
    }

    // ------------------------------------------------------- proving it's you

    private func canAuthenticate() -> Bool {
        var error: NSError?
        return LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error)
    }

    /// Resolves { ok: true } only after Face ID, Touch ID or the phone's passcode.
    @objc func authenticate(_ call: CAPPluginCall) {
        // iOS crashes the app if this text is empty, so an empty title gets ours too.
        let asked = call.getString("title") ?? ""
        let reason = asked.isEmpty ? "Leave locked mode?" : asked
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            call.resolve(["ok": false, "error": "No passcode is set up on this phone"])
            return
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, failure in
            DispatchQueue.main.async {
                var out: [String: Any] = ["ok": ok]
                if let failure = failure { out["error"] = failure.localizedDescription }
                call.resolve(out)
            }
        }
    }

    // ----------------------------------------------------------------- music

    private var hasMusicAccess: Bool {
        MPMediaLibrary.authorizationStatus() == .authorized
    }

    /// Runs `work` with true once the user has allowed access to Apple Music, asking the first time.
    private func withMusicAccess(_ work: @escaping (Bool) -> Void) {
        switch MPMediaLibrary.authorizationStatus() {
        case .authorized:
            DispatchQueue.main.async { work(true) }
        case .notDetermined:
            MPMediaLibrary.requestAuthorization { status in
                DispatchQueue.main.async { work(status == .authorized) }
            }
        default:
            DispatchQueue.main.async { work(false) }
        }
    }

    /// action: "toggle" | "next" | "previous". Apple Music only (see the note at the top).
    @objc func media(_ call: CAPPluginCall) {
        let action = call.getString("action") ?? "toggle"
        withMusicAccess { allowed in
            guard allowed else {
                call.resolve()
                return
            }
            let player = MPMusicPlayerController.systemMusicPlayer
            switch action {
            case "next":
                player.skipToNextItem()
            case "previous":
                player.skipToPreviousItem()
            default:
                if player.playbackState == .playing {
                    player.pause()
                } else {
                    player.play()
                }
            }
            call.resolve()
        }
    }

    /// Opens the music app so a playlist can be started before locking in.
    @objc func openMusicApp(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let app = UIApplication.shared
            if let spotify = URL(string: "spotify:"), app.canOpenURL(spotify) {
                app.open(spotify, options: [:], completionHandler: nil)
            } else if let music = URL(string: "music:") {
                app.open(music, options: [:], completionHandler: nil)
            }
            call.resolve()
        }
    }

    /// "Show the song title": ask for Apple Music access the first time, afterwards open Settings.
    @objc func openNowPlayingSettings(_ call: CAPPluginCall) {
        if MPMediaLibrary.authorizationStatus() == .notDetermined {
            withMusicAccess { _ in call.resolve() }
        } else {
            openAppSettings(call)
        }
    }

    // ---------------------------------------------------------------- backup

    /// Writes text to a file and opens the share sheet (save to Files, mail it, ...).
    @objc func shareFile(_ call: CAPPluginCall) {
        let requested = call.getString("name") ?? "gym-time-backup.json"
        let name = (requested as NSString).lastPathComponent
        let text = call.getString("text") ?? ""
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            // A picture arrives as base64 instead of text.
            if let encoded = call.getString("base64"), let data = Data(base64Encoded: encoded) {
                try data.write(to: url, options: .atomic)
            } else {
                try text.write(to: url, atomically: true, encoding: .utf8)
            }
        } catch {
            call.reject("Could not create the file to share")
            return
        }
        DispatchQueue.main.async {
            guard let screen = self.bridge?.viewController else {
                call.reject("Could not open the share sheet")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // iPads show this as a bubble and need to know where to point it.
            sheet.popoverPresentationController?.sourceView = screen.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: screen.view.bounds.midX, y: screen.view.bounds.midY, width: 0, height: 0)
            screen.present(sheet, animated: true, completion: nil)
            call.resolve()
        }
    }

    // --------------------------------------------------------------- helpers

    private func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
            call.resolve()
        }
    }
}
