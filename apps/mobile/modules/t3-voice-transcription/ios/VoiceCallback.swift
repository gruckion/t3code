import AVFoundation
import CallKit
import Foundation
import UIKit
import WebRTC

/// Reports one incoming Live voice call to the system. Use it on the main queue only.
final class VoiceCallback: NSObject, CXProviderDelegate {
  enum Action: String { case answer, end, mute, unmute }

  private enum Failure: LocalizedError {
    case invalidID, busy, ended
    var errorDescription: String? {
      switch self {
      case .invalidID: return "The callback id is not a UUID."
      case .busy: return "Another voice callback is active."
      case .ended: return "The voice callback ended before it could ring."
      }
    }
  }

  private struct Call {
    let id: String
    let uuid: UUID
    var answered = false
    var announced = false
  }

  private let onAction: (String, Action) -> Void
  private let onAnsweredChange: (Bool) -> Void
  private let rtc = RTCAudioSession.sharedInstance()
  private var provider: CXProvider?
  private var call: Call?
  private var timeout: DispatchWorkItem?
  private var audioActive = false
  private var scheduled: (id: String, completion: (Error?) -> Void)?
  private var countdown: UIBackgroundTaskIdentifier = .invalid

  init(
    onAction: @escaping (String, Action) -> Void, onAnsweredChange: @escaping (Bool) -> Void
  ) {
    self.onAction = onAction
    self.onAnsweredChange = onAnsweredChange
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

  func show(_ id: String, completion: @escaping (Error?) -> Void) {
    guard let uuid = UUID(uuidString: id) else { return completion(Failure.invalidID) }
    guard call == nil, scheduled == nil else { return completion(Failure.busy) }
    call = Call(id: id, uuid: uuid)

    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: "Mine Live Voice")
    update.localizedCallerName = "Mine Live Voice"
    update.hasVideo = false
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false
    let provider = activeProvider()
    provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
      DispatchQueue.main.async {
        guard let self else { return completion(Failure.ended) }
        if let error {
          if self.call?.uuid == uuid { self.clear() }
          return completion(error)
        }
        guard let call = self.call, call.uuid == uuid else {
          // It ended while the system was still accepting it.
          provider.reportCall(with: uuid, endedAt: nil, reason: .remoteEnded)
          return completion(Failure.ended)
        }
        if !call.answered { self.expire(uuid, after: 30) }
        completion(nil)
      }
    }
  }

  /// The app ended the call, so this sends no `end` action back.
  func end(_ id: String) {
    cancelCountdown(id)
    guard let call, call.uuid == UUID(uuidString: id) else { return }
    provider?.reportCall(with: call.uuid, endedAt: nil, reason: .remoteEnded)
    clear()
  }

  func invalidate() {
    if let scheduled { cancelCountdown(scheduled.id) }
    if let call { end(call.id) }
    provider?.invalidate()
    provider = nil
    // An invalidated provider sends no deactivation callback.
    if audioActive { deactivateAudio() }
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
      self.clear()
      self.onAction(call.id, .end)
    }
    timeout = work
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
  }

  private func clear() {
    timeout?.cancel()
    timeout = nil
    guard let ended = call else { return }
    call = nil
    guard ended.answered else { return }
    onAnsweredChange(false)
    rtc.isAudioEnabled = false
    // While the system still holds the session, didDeactivate hands audio back to WebRTC.
    if !audioActive { rtc.useManualAudio = false }
  }

  private func deactivateAudio() {
    audioActive = false
    rtc.isAudioEnabled = false
    rtc.audioSessionDidDeactivate(AVAudioSession.sharedInstance())
    if call?.answered != true { rtc.useManualAudio = false }
  }

  func providerDidReset(_ provider: CXProvider) {
    guard let call else { return }
    clear()
    onAction(call.id, .end)
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    // CallKit activates the session. WebRTC must not start its audio unit before that.
    rtc.useManualAudio = true
    rtc.isAudioEnabled = false
    self.call?.answered = true
    onAnsweredChange(true)
    do {
#if compiler(>=6.2) // Xcode 26
      let bluetooth: AVAudioSession.CategoryOptions = .allowBluetoothHFP
#else
      let bluetooth: AVAudioSession.CategoryOptions = .allowBluetooth
#endif
      try AVAudioSession.sharedInstance().setCategory(
        .playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, bluetooth])
    } catch {
      NSLog("Live Voice could not prepare the call: %@", error.localizedDescription)
      action.fail()
      provider.reportCall(with: call.uuid, endedAt: nil, reason: .failed)
      clear()
      onAction(call.id, .end)
      return
    }
    // Activation normally follows at once. End the call if it never does.
    expire(call.uuid, after: 10)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    clear()
    onAction(call.id, .end)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    guard let call, call.uuid == action.callUUID else { return action.fail() }
    onAction(call.id, action.isMuted ? .mute : .unmute)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    // Always forward this, so WebRTC's activation count matches the deactivation.
    audioActive = true
    rtc.audioSessionDidActivate(audioSession)
    guard let call, call.answered else { return }
    timeout?.cancel()
    timeout = nil
    rtc.isAudioEnabled = true
    guard !call.announced else { return }
    self.call?.announced = true
    onAction(call.id, .answer)
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    guard audioActive else { return }
    deactivateAudio()
  }
}
