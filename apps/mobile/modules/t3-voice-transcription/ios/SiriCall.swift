import Foundation

/// Passes a Siri call request to JavaScript, which holds the signed connection to the server.
/// The server then rings this iPhone. iOS does not let a locked app start a call itself.
/// Use the instance on the main queue only.
public final class SiriCall {
  static let shared = SiriCall()

  public enum Failure: Error, CustomLocalizedStringResourceConvertible {
    case noThread, notRunning, unreachable
    public var localizedStringResource: LocalizedStringResource {
      switch self {
      case .noThread: return "Start one Live Voice call in the app first."
      case .notRunning: return "Open the app once, then ask again."
      case .unreachable: return "Your Mac did not accept the call request."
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

  /// Returns when the server accepted the request.
  public static func request() async throws {
    try await withCheckedThrowingContinuation { (waiting: CheckedContinuation<Void, Error>) in
      DispatchQueue.main.async {
        shared.start { failure in
          if let failure { waiting.resume(throwing: failure) } else { waiting.resume() }
        }
      }
    }
  }

  // An intent has 30 seconds. Leave Siri time to speak the error.
  func start(timeout: Double = 15, completion: @escaping (Failure?) -> Void) {
    guard let threadId else { return completion(.noThread) }
    // A repeated request replaces the one that is still open.
    if let previous = pending?["id"] { finish(previous, .unreachable) }
    let id = UUID().uuidString
    let request = ["id": id, "threadId": threadId]
    pending = request
    self.completion = completion
    onRequest?(request)
    DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
      guard let self else { return }
      self.finish(id, self.onRequest == nil ? .notRunning : .unreachable)
    }
  }

  func finish(_ id: String, _ failure: Failure?) {
    guard pending?["id"] == id else { return }
    let completion = completion
    pending = nil
    self.completion = nil
    completion?(failure)
  }
}
