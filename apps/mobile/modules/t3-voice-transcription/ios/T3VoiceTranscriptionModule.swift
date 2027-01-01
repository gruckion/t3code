import AVFoundation
import AudioToolbox
import ExpoModulesCore
import Foundation

public class T3VoiceTranscriptionModule: Module {
  private let callAudio = LiveVoiceAudio()
  private var live: LivePcmStream?
  private let callback = VoiceCallback.shared

  public func definition() -> ModuleDefinition {
    Name("T3VoiceTranscription")

    Events("onLivePcm", "onLivePcmError", "onVoiceCallback", "voiceCallbackPush",
      "onLiveVoiceCallEnded", "siriCallRequested")

    OnCreate {
      DispatchQueue.main.async { [weak self, callAudio, callback] in
        callback.attach(
          callAudio,
          onAction: { self?.sendEvent("onVoiceCallback", $0) },
          onPush: { self?.sendEvent("voiceCallbackPush", $0) },
          onLiveEnd: { self?.sendEvent("onLiveVoiceCallEnded", ["id": $0]) })
        SiriCall.shared.onRequest = { self?.sendEvent("siriCallRequested", $0) }
      }
    }

    AsyncFunction("getVoicePushToken") { (promise: Promise) in
      VoicePush.shared.token { promise.resolve($0 as Any?) }
    }.runOnQueue(.main)

    AsyncFunction("getPendingVoicePush") { () -> [String: String]? in
      self.callback.takePendingPush()
    }.runOnQueue(.main)

    AsyncFunction("setSiriCallThread") { (threadId: String) in
      SiriCall.shared.threadId = threadId
    }

    AsyncFunction("getPendingSiriCall") { () -> [String: String]? in
      SiriCall.shared.pending
    }.runOnQueue(.main)

    AsyncFunction("finishSiriCall") { (id: String, accepted: Bool) in
      SiriCall.shared.finish(id, accepted ? nil : .unreachable)
    }.runOnQueue(.main)

    AsyncFunction("setLiveVoiceAudio") { (enabled: Bool) in
      self.callAudio.setEnabled(enabled)
    }.runOnQueue(.main)

    AsyncFunction("scheduleVoiceCallback") { (id: String, promise: Promise) in
      self.callback.schedule(id) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }.runOnQueue(.main)

    AsyncFunction("showVoiceCallback") { (id: String, promise: Promise) in
      self.callback.show(id) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }.runOnQueue(.main)

    AsyncFunction("prepareVoiceCallback") { (id: String) -> Bool in
      self.callback.prepare(id)
    }.runOnQueue(.main)

    AsyncFunction("voiceCallbackMediaConnected") { (id: String, promise: Promise) in
      self.callback.mediaConnected(id) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }.runOnQueue(.main)

    AsyncFunction("endVoiceCallback") { (id: String) in
      self.callback.end(id)
    }.runOnQueue(.main)

    AsyncFunction("startLiveVoiceCall") { (id: String, promise: Promise) in
      self.callback.start(id) { error in
        guard let error else { return promise.resolve() }
        // JavaScript asks for a callback only after this code.
        if (error as? VoiceCallback.Failure) == .denied {
          return promise.reject("ERR_CALL_DENIED", error.localizedDescription)
        }
        promise.reject(error)
      }
    }.runOnQueue(.main)

    AsyncFunction("endLiveVoiceCall") { (id: String) in
      self.callback.end(id)
    }.runOnQueue(.main)

    AsyncFunction("setVoiceCallMuted") { (id: String, muted: Bool, promise: Promise) in
      self.callback.setMuted(id, muted) { error in
        if let error { promise.reject(error) } else { promise.resolve() }
      }
    }.runOnQueue(.main)

    AsyncFunction("startLivePcm") { [weak self] () throws -> Void in
      guard let self else { return }
      live?.stop()
      let stream = LivePcmStream(
        onChunk: { [weak self] pcm in
          self?.sendEvent("onLivePcm", ["pcm": pcm.base64EncodedString()])
        },
        onFailure: { [weak self] error in
          self?.live?.stop()
          self?.live = nil
          self?.sendEvent("onLivePcmError", ["message": error.localizedDescription])
        })
      do {
        try stream.start()
      } catch {
        stream.stop()
        throw error
      }
      live = stream
    }.runOnQueue(.main)

    AsyncFunction("stopLivePcm") {
      live?.stop()
      live = nil
    }.runOnQueue(.main)

    OnDestroy {
      DispatchQueue.main.async { [callAudio, callback] in
        callback.detach(callAudio)
        callAudio.setEnabled(false)
      }
      live?.stop()
    }

    Function("isAppleSpeechAvailable") {
      if #available(iOS 26, *) { return AppleSpeechEngine.isAvailable }
      return false
    }

    AsyncFunction("prepareAppleSpeech") { (locale: String) async throws -> String? in
      guard #available(iOS 26, *) else { throw CocoaError(.featureUnsupported) }
      do {
        return try await AppleSpeechEngine.prepare(locale)
      } catch AppleSpeechEngine.Failure.unsupportedLocale {
        return nil
      }
    }

    AsyncFunction("transcribeWithAppleSpeech") { (uri: URL, locale: String) async throws -> String in
      guard #available(iOS 26, *) else { throw CocoaError(.featureUnsupported) }
      return try await AppleSpeechEngine.transcribe(locale, file: uri)
    }

    AsyncFunction("decodeRecording") { (uri: URL) throws -> Data in
      guard uri.isFileURL else { throw CocoaError(.fileReadUnsupportedScheme) }
      var opened: ExtAudioFileRef?
      try check(ExtAudioFileOpenURL(uri as CFURL, &opened))
      guard let file = opened else { throw CocoaError(.fileReadCorruptFile) }
      defer { ExtAudioFileDispose(file) }
      var format = AudioStreamBasicDescription(
        mSampleRate: 16_000, mFormatID: kAudioFormatLinearPCM,
        mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,
        mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2,
        mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
      let formatSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
      try check(ExtAudioFileSetProperty(file, kExtAudioFileProperty_ClientDataFormat, formatSize, &format))
      var pcm = Data()
      var chunk = [Int16](repeating: 0, count: 8192)
      try chunk.withUnsafeMutableBytes { bytes in
        while true {
          var frames = UInt32(bytes.count / 2)
          var buffers = AudioBufferList(mNumberBuffers: 1, mBuffers: AudioBuffer(
            mNumberChannels: 1, mDataByteSize: UInt32(bytes.count), mData: bytes.baseAddress))
          try check(ExtAudioFileRead(file, &frames, &buffers))
          if frames == 0 { break }
          let count = Int(frames) * 2
          pcm.append(contentsOf: bytes.prefix(count))
        }
      }
      guard !pcm.isEmpty else { throw CocoaError(.fileReadCorruptFile) }
      return pcm
    }
  }
}

private func check(_ status: OSStatus) throws {
  guard status == noErr else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
}
