import AVFoundation
import Foundation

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
class CXCallAction {
  let callUUID: UUID
  var fulfilled = false
  init(call: UUID) { callUUID = call }
  func fulfill() { fulfilled = true }
  func fail() {}
}
final class CXAnswerCallAction: CXCallAction {}
final class CXEndCallAction: CXCallAction {}
final class CXSetMutedCallAction: CXCallAction { var isMuted = true }
protocol CXProviderDelegate: AnyObject {}

final class CXProvider {
  static var reported: [UUID] = []
  static var ended: [(id: UUID, reason: CXCallEndedReason)] = []
  static var refusal: Error?
  init(configuration: CXProviderConfiguration) {}
  func setDelegate(_ delegate: CXProviderDelegate?, queue: DispatchQueue?) {}
  func invalidate() {}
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
