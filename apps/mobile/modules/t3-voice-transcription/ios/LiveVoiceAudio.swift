import AVFoundation

// WebRTC owns activation and can reset the category when the route changes.
final class LiveVoiceAudio: NSObject {
  private let session = AVAudioSession.sharedInstance()
  /// The system call screen has its own speaker button.
  var systemCall = false
  private var running = false
  private var overrodeReceiver = false
  private var enabledHaptics = false

  func setEnabled(_ enabled: Bool) {
    guard running != enabled else { return }
    running = enabled
    if enabled {
      NotificationCenter.default.addObserver(
        self, selector: #selector(routeChanged),
        name: AVAudioSession.routeChangeNotification, object: session)
      configure()
    } else {
      NotificationCenter.default.removeObserver(self)
      if overrodeReceiver && session.category == .playAndRecord {
        try? session.overrideOutputAudioPort(.none)
      }
      if enabledHaptics { try? session.setAllowHapticsAndSystemSoundsDuringRecording(false) }
      overrodeReceiver = false
      enabledHaptics = false
    }
  }

  @objc private func routeChanged(_ notification: Notification) {
    let reason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      // Keep the receiver when the person turns the speaker off on the call screen.
      if self.systemCall, reason == AVAudioSession.RouteChangeReason.override.rawValue { return }
      self.configure()
    }
  }

  private func configure() {
    guard running, session.category == .playAndRecord else { return }
    // The temporary override expires on route changes, so a headset can take over.
    let outputs = session.currentRoute.outputs
    if outputs.count == 1 && outputs.first?.portType == .builtInReceiver {
      do {
        try session.overrideOutputAudioPort(.speaker)
        overrodeReceiver = true
      } catch { NSLog("Live Voice could not select speaker: %@", error.localizedDescription) }
    } else if outputs.first?.portType != .builtInSpeaker {
      overrodeReceiver = false
    }
    if !session.allowHapticsAndSystemSoundsDuringRecording {
      do {
        try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
        enabledHaptics = true
      } catch { NSLog("Live Voice could not enable haptics: %@", error.localizedDescription) }
    }
  }
}
