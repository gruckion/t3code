import Foundation
import PushKit

/// Receives VoIP pushes for Live voice calls. Use it on the main queue only.
final class VoicePush: NSObject, PKPushRegistryDelegate {
  static let shared = VoicePush()

  private var registry: PKPushRegistry?
  private var waiting: [(String?) -> Void] = []

  func start() {
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
    guard registry == nil, modes?.contains("voip") == true,
      let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let profile = try? Data(contentsOf: url), Self.allowsPush(profile)
    else { return }
    let created = PKPushRegistry(queue: .main)
    created.delegate = self
    created.desiredPushTypes = [.voIP]
    registry = created
  }

  /// iOS has no public way to read the signed entitlements, so read the signing profile.
  static func allowsPush(_ profile: Data) -> Bool {
    guard let start = profile.range(of: Data("<?xml".utf8)),
      let end = profile.range(of: Data("</plist>".utf8), in: start.lowerBound..<profile.endIndex),
      let plist = try? PropertyListSerialization.propertyList(
        from: profile.subdata(in: start.lowerBound..<end.upperBound), format: nil)
        as? [String: Any],
      let entitlements = plist["Entitlements"] as? [String: Any]
    else { return false }
    return entitlements["aps-environment"] is String
  }

  /// Apple can take a moment to issue the first token. Without one, pushes stay off.
  func token(_ completion: @escaping (String?) -> Void) {
    guard let registry else { return completion(nil) }
    if let token = registry.pushToken(for: .voIP) { return completion(Self.hex(token)) }
    waiting.append(completion)
    guard waiting.count == 1 else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.resolve(nil) }
  }

  private func resolve(_ token: String?) {
    let completions = waiting
    waiting = []
    completions.forEach { $0(token) }
  }

  private static func hex(_ token: Data) -> String {
    token.map { String(format: "%02x", $0) }.joined()
  }

  func pushRegistry(
    _ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType
  ) {
    resolve(Self.hex(credentials.token))
  }

  func pushRegistry(
    _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType, completion: @escaping () -> Void
  ) {
    VoiceCallback.shared.receivePush(
      payload.dictionaryPayload["id"] as? String, completion: completion)
  }
}
