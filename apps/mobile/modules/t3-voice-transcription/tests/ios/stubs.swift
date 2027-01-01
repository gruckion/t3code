import AVFoundation
import Foundation
import UIKit

final class BackgroundTasks {
  static let shared = BackgroundTasks()
  var running: Set<Int> = []
  /// The system's expiration handlers. Call one to simulate the end of the background time.
  var expirations: [Int: () -> Void] = [:]
  private var next = 1
  func beginBackgroundTask(
    withName: String, expirationHandler: (() -> Void)?
  ) -> UIBackgroundTaskIdentifier {
    defer { next += 1 }
    running.insert(next)
    expirations[next] = expirationHandler
    return UIBackgroundTaskIdentifier(rawValue: next)
  }
  func endBackgroundTask(_ task: UIBackgroundTaskIdentifier) { running.remove(task.rawValue) }
}

final class LiveVoiceAudio { var systemCall = false }

final class RTCAudioSession {
  private static let session = RTCAudioSession()
  static func sharedInstance() -> RTCAudioSession { session }
  var useManualAudio = false
  var isAudioEnabled = false
  func audioSessionDidActivate(_ session: AVAudioSession) {}
  func audioSessionDidDeactivate(_ session: AVAudioSession) {}
}

struct CXHandle {
  enum HandleType { case generic }
  let type: HandleType
  let value: String
}
final class CXCallUpdate {
  var remoteHandle: CXHandle?
  var localizedCallerName: String?
  var hasVideo = false
  var supportsHolding = false
  var supportsGrouping = false
  var supportsUngrouping = false
  var supportsDTMF = false
}
final class CXProviderConfiguration {
  var supportsVideo = false
  var maximumCallGroups = 1
  var maximumCallsPerCallGroup = 1
  var supportedHandleTypes: Set<CXHandle.HandleType> = []
  var includesCallsInRecents = false
}
struct CXErrorCodeIncomingCallError: Error {
  enum Code { case unknown, filteredByDoNotDisturb }
  let code: Code
}
enum CXCallEndedReason { case failed, remoteEnded, unanswered }
typealias CXAction = CXCallAction
class CXCallAction {
  let uuid = UUID()
  let callUUID: UUID
  var fulfilled = false
  var failed = false
  init(call: UUID) { callUUID = call }
  func fulfill() { fulfilled = true }
  func fail() { failed = true }
}
final class CXStartCallAction: CXCallAction {
  init(call: UUID, handle: CXHandle) { super.init(call: call) }
}
final class CXTransaction {
  let action: CXCallAction
  init(action: CXCallAction) { self.action = action }
}
final class CXCallController {
  static var requested: [UUID] = []
  static var last: CXCallAction?
  static var refusal: Error?
  func request(_ transaction: CXTransaction, completion: @escaping (Error?) -> Void) {
    Self.requested.append(transaction.action.callUUID)
    Self.last = transaction.action
    completion(Self.refusal)
  }
}
final class CXAnswerCallAction: CXCallAction {}
final class CXEndCallAction: CXCallAction {}
final class CXSetMutedCallAction: CXCallAction {
  let isMuted: Bool
  init(call: UUID, muted: Bool) {
    isMuted = muted
    super.init(call: call)
  }
}
protocol CXProviderDelegate: AnyObject {}

final class CXProvider {
  static var reported: [UUID] = []
  static var ended: [(id: UUID, reason: CXCallEndedReason)] = []
  static var refusal: Error?
  static var connected: [UUID] = []
  init(configuration: CXProviderConfiguration) {}
  func setDelegate(_ delegate: CXProviderDelegate?, queue: DispatchQueue?) {}
  func invalidate() {}
  func reportCall(with id: UUID, updated: CXCallUpdate) {}
  func reportOutgoingCall(with id: UUID, startedConnectingAt: Date?) {}
  func reportOutgoingCall(with id: UUID, connectedAt: Date?) { Self.connected.append(id) }
  func reportCall(with id: UUID, endedAt: Date?, reason: CXCallEndedReason) {
    Self.ended.append((id, reason))
  }
  func reportNewIncomingCall(
    with id: UUID, update: CXCallUpdate, completion: @escaping (Error?) -> Void
  ) {
    Self.reported.append(id)
    completion(Self.refusal)
  }
}
