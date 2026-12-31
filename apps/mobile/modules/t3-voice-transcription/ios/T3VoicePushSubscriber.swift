import ExpoModulesCore
import UIKit

public final class T3VoicePushSubscriber: ExpoAppDelegateSubscriber {
  // iOS delivers a waiting push only after launch creates the registry.
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    VoicePush.shared.start()
    return true
  }
}
