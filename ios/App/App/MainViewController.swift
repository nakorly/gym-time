import Capacitor
import UIKit

/// The app's one screen: Capacitor's web view, plus our own plugin.
class MainViewController: CAPBridgeViewController {

    /// Called by Capacitor once the bridge exists. This is where an app adds
    /// plugins that live in the app itself rather than in an npm package.
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GymTimePlugin())
    }
}
