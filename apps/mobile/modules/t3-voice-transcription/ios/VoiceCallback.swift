import AVFoundation
import CallKit
import Foundation
import UIKit
import WebRTC

/// Shows one Live voice call in the system call UI: a callback, or a call the person started.
/// Use it on the main queue only.
/// A push can start a call before JavaScript loads, so the call outlives the Expo module.
final class VoiceCallback: NSObject, CXProviderDelegate {
  static let shared = VoiceCallback()

  enum Action: String { case ringing, answer, end, mute, unmute }
  /// Why a call ended without a hang-up. `blocked` means Focus.
  enum EndStatus: String { case blocked, missed, failed, declined }
  /// The `id`, `action` and optional `status` that JavaScript receives.
  typealias Event = [String: String]

  enum Failure: LocalizedError {
    case invalidID, busy, ended, denied
    var errorDescription: String? {
      switch self {
      case .invalidID: return "The callback id is not a UUID."
      case .busy: return "Another voice callback is active."
      case .ended: return "The voice callback ended before it could ring."
      case .denied: return "iOS refused to start the call."
      }
    }
  }

  private struct Call {
    let id: String
    let uuid: UUID
    let pushed: Bool
    /// The person started this call in the app, so nobody has to answer it.
    var outgoing = false
    let incomingAt = Date()
    var ringingAt: Date?
    var answerAt: Date?
    var preparing = false
    var answered = false
    var announced = false
    /// A Siri call is live in CallKit before JavaScript has a peer connection.
    var awaitingMedia = false
  }

  private weak var audio: LiveVoiceAudio?
  private var onAction: ((Event) -> Void)?
  private var onPush: ((Event) -> Void)?
  private var onLiveEnd: ((String) -> Void)?
  private let controller = CXCallController()
  private var starting: ((Error?) -> Void)?
  /// The mute change that the app asked CallKit to make.
  private var muting: (action: UUID, completion: (Error?) -> Void)?
  private var pendingPush: Event?
  private lazy var rtc = RTCAudioSession.sharedInstance()
  private var provider: CXProvider?
  private var call: Call?
  var isBusy: Bool { call != nil || scheduled != nil }
  private var timeout: DispatchWorkItem?
  private var audioActive = false
  private var answering: CXAnswerCallAction?
  private var activation: ((Error?) -> Void)?
  private var setupTask: UIBackgroundTaskIdentifier = .invalid
  private var scheduled: (id: String, completion: (Error?) -> Void)?
  private var countdown: UIBackgroundTaskIdentifier = .invalid

  func attach(
    _ audio: LiveVoiceAudio, onAction: @escaping (Event) -> Void,
    onPush: @escaping (Event) -> Void, onLiveEnd: @escaping (String) -> Void
  ) {
    // A JavaScript reload can create the new module before it destroys the old one.
    if let previous = self.audio { detach(previous) }
    self.audio = audio
    self.onAction = onAction
    self.onPush = onPush
    self.onLiveEnd = onLiveEnd
    audio.systemCall = call?.answered == true
  }

  func detach(_ audio: LiveVoiceAudio) {
    guard self.audio === audio else { return }
    // The next JavaScript instance can still take a pushed call that nobody answered.
    if call.map({ !$0.pushed || $0.answered }) ?? true { invalidate() }
    self.audio = nil
    onAction = nil
    onPush = nil
    onLiveEnd = nil
  }

  /// The latest state of the pushed call, for JavaScript that loads after the push.
  func takePendingPush() -> Event? {
    defer { if pendingPush?["action"] == Action.end.rawValue { pendingPush = nil } }
    return pendingPush
  }

  /// iOS stops the app if a VoIP push does not report a call, so this always reports one.
  func receivePush(_ id: String?, completion: @escaping () -> Void) {
    let pushed = id.flatMap(UUID.init(uuidString:))
    if let id, pushed != nil, call == nil, scheduled == nil {
      return show(id, pushed: true) { _ in completion() }
    }
    let uuid = pushed ?? UUID()
    let repeated = call?.uuid == uuid
    let provider = activeProvider()
    provider.reportNewIncomingCall(with: uuid, update: callUpdate()) { [weak self] error in
      DispatchQueue.main.async {
        if !repeated {
          if error == nil { provider.reportCall(with: uuid, endedAt: nil, reason: .failed) }
          if let id, pushed != nil { self?.onPush?(Self.event(id, .end, .failed)) }
        }
        completion()
      }
    }
  }

  private static func event(
    _ id: String, _ action: Action, _ status: EndStatus?, call: Call? = nil
  ) -> Event {
    var event = ["id": id, "action": action.rawValue]
    event["status"] = status?.rawValue
    if let call, !call.outgoing, action == .ringing || action == .answer {
      func millis(_ date: Date) -> String { String(Int64(date.timeIntervalSince1970 * 1000)) }
      event["incomingAt"] = millis(call.incomingAt)
      event["ringingAt"] = call.ringingAt.map(millis)
      event["answerAt"] = call.answerAt.map(millis)
    }
    return event
  }

  private func send(_ call: Call, _ action: Action, _ status: EndStatus? = nil) {
    if call.outgoing, action == .end {
      onLiveEnd?(call.id)
      return
    }
    onAction?(Self.event(call.id, action, status, call: call))
    if call.pushed, action == .answer || action == .end { sendPush(call.id, action, status) }
  }

  private func sendPush(_ id: String, _ action: Action, _ status: EndStatus? = nil) {
    let event = Self.event(id, action, status, call: call)
    pendingPush = event
    onPush?(event)
  }

  // The JS clock can pause when the phone locks immediately after hang-up.
  func schedule(_ id: String, completion: @escaping (Error?) -> Void) {
    guard call == nil, scheduled == nil else { return completion(Failure.busy) }
    scheduled = (id, completion)
    countdown = UIApplication.shared.beginBackgroundTask(withName: "Live voice callback") {
      [weak self] in
      self?.cancelCountdown(id)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
      guard let self, let pending = self.scheduled, pending.id == id else { return }
      self.scheduled = nil
      self.show(id, completion: pending.completion)
      self.finishCountdown()
    }
  }

  private func finishCountdown() {
    guard countdown != .invalid else { return }
    UIApplication.shared.endBackgroundTask(countdown)
    countdown = .invalid
  }

  private func cancelCountdown(_ id: String) {
    guard let pending = scheduled, pending.id == id else { return }
    scheduled = nil
    finishCountdown()
    pending.completion(Failure.ended)
  }

  func show(_ id: String, pushed: Bool = false, completion: @escaping (Error?) -> Void) {
    guard let uuid = UUID(uuidString: id) else { return completion(Failure.invalidID) }
    guard call == nil, scheduled == nil else { return completion(Failure.busy) }
    call = Call(id: id, uuid: uuid, pushed: pushed)

    let provider = activeProvider()
    provider.reportNewIncomingCall(with: uuid, update: callUpdate()) { [weak self] error in
      DispatchQueue.main.async {
        guard let self else { return completion(Failure.ended) }
        if let error {
          if self.call?.uuid == uuid {
            self.clear()
            let focus = (error as? CXErrorCodeIncomingCallError)?.code == .filteredByDoNotDisturb
            if pushed { self.sendPush(id, .end, focus ? .blocked : .failed) }
          }
          return completion(error)
        }
        guard let call = self.call, call.uuid == uuid else {
          // It ended while the system was still accepting it.
          provider.reportCall(with: uuid, endedAt: nil, reason: .remoteEnded)
          return completion(Failure.ended)
        }
        if !call.answered {
          self.call?.ringingAt = Date()
          self.expire(uuid, after: 30)
          if pushed {
            // PushKit can finish before JavaScript has restored the locked connection.
            self.beginRingingTask(uuid)
            self.sendPush(id, .ringing)
          }
        }
        completion(nil)
      }
    }
  }

  /// Shows a call that the person started. Completes when the system has activated the audio.
  /// After an error, the app can continue the same call without the system UI.
  /// The id of a Siri request can start one call, and only while Siri still waits for it.
  func start(_ id: String, completion: @escaping (Error?) -> Void) {
    guard let uuid = UUID(uuidString: id) else { return completion(Failure.invalidID) }
    guard SiriCall.shared.claim(id) else { return completion(Failure.ended) }
    guard !isBusy else {
      SiriCall.shared.finish(id, .busy)
      return completion(Failure.busy)
    }
    call = Call(id: id, uuid: uuid, pushed: false, outgoing: true)
    starting = completion
    _ = activeProvider()
    expire(uuid, after: 5)
    let handle = CXHandle(type: .generic, value: "T3 Code")
    let action = CXStartCallAction(call: uuid, handle: handle)
    controller.request(CXTransaction(action: action)) { [weak self] error in
      DispatchQueue.main.async {
        guard let self, let error, self.call?.uuid == uuid else { return }
        NSLog("Live Voice could not start the system call: %@", error.localizedDescription)
        self.clear(SiriCall.shared.isClosed(id) ? Failure.ended : Failure.denied)
      }
    }
  }

  // Negotiate transport while ringing. Only CallKit's didActivate may enable the audio unit.
  func prepare(_ id: String) -> Bool {
    guard let call, call.uuid == UUID(uuidString: id), !call.outgoing, !call.answered,
          !call.preparing else { return false }
    self.call?.preparing = true
    rtc.useManualAudio = true
    rtc.isAudioEnabled = false
    if !call.pushed { beginRingingTask(call.uuid) }
    return true
  }

  private func beginRingingTask(_ uuid: UUID) {
    setupTask = UIApplication.shared.beginBackgroundTask(withName: "Live voice ringing") {
      [weak self] in
      guard let self, self.call?.uuid == uuid, self.call?.answered == false else { return }
      self.finishSetup(nil)
    }
  }

  /// Shows a mute change from the app in the system call UI. Completes when CallKit applied it,
  /// or at once when the call is already gone.
  func setMuted(_ id: String, _ muted: Bool, completion: @escaping (Error?) -> Void) {
    guard let call, call.answered, call.uuid == UUID(uuidString: id) else { return completion(nil) }
    guard muting == nil else { return completion(Failure.busy) }
    let action = CXSetMutedCallAction(call: call.uuid, muted: muted)
    muting = (action.uuid, completion)
    controller.request(CXTransaction(action: action)) { [weak self] error in
      DispatchQueue.main.async {
        guard let self, let error, self.muting?.action == action.uuid else { return }
        self.finishMuting(error)
      }
    }
  }

  private func finishMuting(_ error: Error?) {
    let completion = muting?.completion
    muting = nil
    completion?(error)
  }

  /// A system hang-up stops the audio that kept a locked app running. JavaScript still has to
  /// close the call and schedule a callback.
  private func allowTeardown() {
    var task = UIBackgroundTaskIdentifier.invalid
    let finish = {
      guard task != .invalid else { return }
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    task = UIApplication.shared.beginBackgroundTask(
      withName: "Live voice hang-up", expirationHandler: finish)
    DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: finish)
  }

  /// The app ended the call, so this sends no `end` action back.
  func end(_ id: String) {
    cancelCountdown(id)
    guard let call, call.uuid == UUID(uuidString: id) else { return }
    provider?.reportCall(with: call.uuid, endedAt: nil, reason: .remoteEnded)
    clear()
    if call.pushed { pendingPush = nil }
  }

  func invalidate() {
    if let scheduled { cancelCountdown(scheduled.id) }
    if let call { end(call.id) }
    provider?.invalidate()
    provider = nil
    // An invalidated provider sends no deactivation callback.
    if audioActive { deactivateAudio() }
  }

  private func callUpdate() -> CXCallUpdate {
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: "T3 Code")
    update.localizedCallerName = "T3 Code"
    update.hasVideo = false
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false
    return update
  }

  private func activeProvider() -> CXProvider {
    if let provider { return provider }
    let configuration = CXProviderConfiguration()
    configuration.supportsVideo = false
    configuration.maximumCallGroups = 1
    configuration.maximumCallsPerCallGroup = 1
    configuration.supportedHandleTypes = [.generic]
    configuration.includesCallsInRecents = false
    let created = CXProvider(configuration: configuration)
    created.setDelegate(self, queue: .main)
    provider = created
    return created
  }

  private func expire(_ uuid: UUID, after seconds: Double) {
    timeout?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self, let call = self.call, call.uuid == uuid else { return }
      self.provider?.reportCall(
        with: uuid, endedAt: nil, reason: call.answered ? .failed : .unanswered)
      let failedStart = self.starting != nil
      self.clear()
      // The rejected start already tells JavaScript to continue without the system call.
      if !failedStart { self.send(call, .end, call.answered ? .failed : .missed) }
    }
    timeout = work
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
  }

  private func clear(_ error: Error? = Failure.ended) {
    timeout?.cancel()
    timeout = nil
    guard let ended = call else { return }
    call = nil
    answering?.fail()
    answering = nil
    finishSetup(Failure.ended)
    finishMuting(nil)
    // After a denial, JavaScript can still ask for a callback for the same Siri request.
    if (error as? Failure) != .denied { SiriCall.shared.finish(ended.id, .failed) }
    let started = starting
    starting = nil
    defer { started?(error) }
    guard ended.answered || ended.preparing else { return }
    audio?.systemCall = false
    rtc.isAudioEnabled = false
    // While the system still holds the session, didDeactivate hands audio back to WebRTC.
    if !audioActive { rtc.useManualAudio = false }
  }

  private func deactivateAudio() {
    audioActive = false
    rtc.isAudioEnabled = false
    rtc.audioSessionDidDeactivate(AVAudioSession.sharedInstance())
    if call?.answered != true && call?.preparing != true { rtc.useManualAudio = false }
  }

  func providerDidReset(_ provider: CXProvider) {
    guard let call else { return }
    let failedStart = starting != nil
    clear()
    if !failedStart { send(call, .end, .failed) }
  }

  /// Marks the call as answered and sets up its audio. CallKit then activates the session.
  private func prepareAudio() throws {
    // CallKit activates the session. WebRTC must not start its audio unit before that.
    rtc.useManualAudio = true
    rtc.isAudioEnabled = false
    self.call?.answered = true
    audio?.systemCall = true
#if compiler(>=6.2) // Xcode 26
    let bluetooth: AVAudioSession.CategoryOptions = .allowBluetoothHFP
#else
    let bluetooth: AVAudioSession.CategoryOptions = .allowBluetooth
#endif
    try AVAudioSession.sharedInstance().setCategory(
      .playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, bluetooth])
  }

  func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    guard !SiriCall.shared.isClosed(call.id) else {
      action.fail()
      return clear()
    }
    do { try prepareAudio() } catch {
      action.fail()
      return clear(error)
    }
    if SiriCall.shared.isOpen(call.id) {
      // iOS can suspend the app after the Siri intent returns. Active audio does not prevent that
      // while no peer uses it, so keep the app running until the media connects.
      self.call?.awaitingMedia = true
      expire(call.uuid, after: 10)
      setupTask = UIApplication.shared.beginBackgroundTask(withName: "Live voice Siri call") {
        [weak self] in
        self?.failSetup(call.uuid)
      }
    }
    action.fulfill()
    provider.reportCall(with: call.uuid, updated: callUpdate())
    provider.reportOutgoingCall(with: call.uuid, startedConnectingAt: nil)
    SiriCall.shared.finish(call.id, nil)
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let call, call.uuid == action.callUUID, !call.answered else { return action.fail() }
    self.call?.answerAt = Date()
    do { try prepareAudio() } catch {
      NSLog("Live Voice could not prepare the call: %@", error.localizedDescription)
      action.fail()
      provider.reportCall(with: call.uuid, endedAt: nil, reason: .failed)
      clear()
      send(call, .end, .failed)
      return
    }
    // Keep CallKit connecting while WebRTC negotiates with its audio unit disabled.
    finishSetup(nil)
    answering = action
    setupTask = UIApplication.shared.beginBackgroundTask(withName: "Live voice answer") {
      [weak self] in
      self?.failSetup(call.uuid)
    }
    expire(call.uuid, after: 20)
    if let current = self.call { send(current, .answer) }
  }

  func mediaConnected(_ id: String, completion: @escaping (Error?) -> Void) {
    if let call, call.outgoing, call.announced, call.uuid == UUID(uuidString: id) {
      if call.awaitingMedia {
        self.call?.awaitingMedia = false
        timeout?.cancel()
        timeout = nil
        finishSetup(nil)
      }
      return completion(nil)
    }
    guard let action = answering, action.callUUID == UUID(uuidString: id),
          let call, call.uuid == action.callUUID else { return completion(Failure.ended) }
    activation = completion
    answering = nil
    expire(call.uuid, after: 10)
    action.fulfill()
    if audioActive { enableAudio() }
  }

  private func finishSetup(_ error: Error?) {
    let completion = activation
    activation = nil
    if setupTask != .invalid {
      UIApplication.shared.endBackgroundTask(setupTask)
      setupTask = .invalid
    }
    completion?(error)
  }

  private func failSetup(_ uuid: UUID) {
    guard let call, call.uuid == uuid, !call.announced || call.awaitingMedia else { return }
    provider?.reportCall(with: uuid, endedAt: nil, reason: .failed)
    let failedStart = starting != nil
    clear()
    // The rejected start already tells JavaScript.
    if !failedStart { send(call, .end, .failed) }
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    guard let pending = answering, pending.uuid == action.uuid else { return }
    answering = nil
    failSetup(pending.callUUID)
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    allowTeardown()
    // Send this first. Completing a start lets JavaScript open the microphone.
    send(call, .end, call.answered ? nil : .declined)
    clear(nil)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    action.fulfill()
    // JavaScript already applied its own change. An echo could undo a newer one.
    if muting?.action == action.uuid { return finishMuting(nil) }
    send(call, action.isMuted ? .mute : .unmute)
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    // Always forward this, so WebRTC's activation count matches the deactivation.
    audioActive = true
    rtc.audioSessionDidActivate(audioSession)
    enableAudio()
  }

  private func enableAudio() {
    guard let call, call.answered, answering == nil else { return }
    if call.awaitingMedia {
      expire(call.uuid, after: 20)
    } else {
      timeout?.cancel()
      timeout = nil
    }
    rtc.isAudioEnabled = true
    guard !call.announced else { return }
    self.call?.announced = true
    guard call.outgoing else { return finishSetup(nil) }
    // The call duration on the lock screen starts here.
    provider?.reportOutgoingCall(with: call.uuid, connectedAt: nil)
    let started = starting
    starting = nil
    started?(nil)
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    guard audioActive else { return }
    deactivateAudio()
  }
}
