import Foundation
import UIKit

/// Passes a Siri call request to JavaScript, which starts the system call with the request id.
/// If iOS refuses that call, JavaScript can ask the server to ring this iPhone instead.
/// Use the instance on the main queue only.
public final class SiriCall {
  static let shared = SiriCall()

  public enum Failure: Error, CustomLocalizedStringResourceConvertible {
    case notRunning, locked, unreachable, busy, failed
    public var localizedStringResource: LocalizedStringResource {
      switch self {
      case .notRunning: return "Open the app once, then ask again."
      case .locked: return "Open T3 Code once while your iPhone is unlocked, then ask again."
      case .unreachable: return "Live Voice could not connect to your Mac."
      case .busy: return "A Live Voice call is already active."
      case .failed: return "Live Voice could not start the call."
      }
    }
  }

  private static let threadKey = "siriCallThread"
  /// The thread of the last Live Voice call. iOS can read it while the phone is locked.
  var threadId: String? {
    get { UserDefaults.standard.string(forKey: Self.threadKey) }
    set { UserDefaults.standard.set(newValue, forKey: Self.threadKey) }
  }

  var onRequest: (([String: String]) -> Void)?
  /// The open request, for JavaScript that loads after Siri started the app.
  private(set) var pending: [String: String]?
  private var completion: ((Failure?) -> Void)?
  private var claimed = false
  /// Nothing here names a chat, and the locked phone keeps the saved chats unreadable.
  private var needsUnlock = false
  /// Finished requests. A late start with one of these ids must not open the microphone.
  private var closed: Set<UUID> = []

  /// Returns when the system call started, or when the server accepted the callback request.
  public static func request() async throws {
    let id = UUID()
    try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { (waiting: CheckedContinuation<Void, Error>) in
        DispatchQueue.main.async {
          let locked = !UIApplication.shared.isProtectedDataAvailable
          shared.start(id, busy: VoiceCallback.shared.isBusy, locked: locked) { failure in
            if let failure { waiting.resume(throwing: failure) } else { waiting.resume() }
          }
        }
      }
    } onCancel: {
      DispatchQueue.main.async { shared.cancel(id) }
    }
  }

  // An intent has 30 seconds. Leave Siri time to speak the error.
  func start(
    _ uuid: UUID, busy: Bool = false, locked: Bool = false, timeout: Double = 15,
    completion: @escaping (Failure?) -> Void
  ) {
    guard !closed.contains(uuid) else { return completion(.failed) }
    guard !busy, pending == nil else { return completion(.busy) }
    let id = uuid.uuidString
    // An empty thread lets JavaScript choose one. `direct` tells it that this build starts the call.
    let request = ["id": id, "threadId": threadId ?? "", "direct": "1"]
    pending = request
    claimed = false
    // Do not refuse yet: JavaScript can still hold a chat that it read before the phone locked.
    needsUnlock = locked && (threadId ?? "").isEmpty
    self.completion = completion
    onRequest?(request)
    DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
      guard let self else { return }
      self.finish(id, self.onRequest == nil ? .notRunning : .unreachable)
    }
  }

  func isOpen(_ id: String) -> Bool {
    guard let open = pending?["id"] else { return false }
    return UUID(uuidString: open) == UUID(uuidString: id)
  }

  func isClosed(_ id: String) -> Bool { UUID(uuidString: id).map(closed.contains) ?? false }

  /// False when this Siri request is over or already tried a call. Other ids are always free.
  func claim(_ id: String) -> Bool {
    guard isOpen(id) else { return !isClosed(id) }
    defer { claimed = true }
    return !claimed
  }

  /// The task can be cancelled before its request starts.
  func cancel(_ uuid: UUID) {
    closed.insert(uuid)
    finish(uuid.uuidString, .failed)
  }

  func finish(_ id: String, _ failure: Failure?) {
    guard isOpen(id), let uuid = UUID(uuidString: id) else { return }
    closed.insert(uuid)
    let completion = completion
    pending = nil
    self.completion = nil
    // A claimed request had a chat, so its failure has another cause.
    let blocked = needsUnlock && !claimed && (failure == .unreachable || failure == .notRunning)
    completion?(blocked ? .locked : failure)
  }
}
