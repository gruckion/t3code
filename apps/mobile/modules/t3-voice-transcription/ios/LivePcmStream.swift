import AVFoundation
import Foundation

/// Streams echo-cancelled 16 kHz mono PCM while speech plays on the same session.
final class LivePcmStream {
  private let engine = AVAudioEngine()
  private let output = AVAudioFormat(
    commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
  private let onChunk: (Data) -> Void
  private let onFailure: (Error) -> Void
  private var observer: NSObjectProtocol?

  init(onChunk: @escaping (Data) -> Void, onFailure: @escaping (Error) -> Void) {
    self.onChunk = onChunk
    self.onFailure = onFailure
  }

  func start() throws {
    let session = AVAudioSession.sharedInstance()
#if compiler(>=6.2) // Xcode 26
    let bluetooth: AVAudioSession.CategoryOptions = .allowBluetoothHFP
#else
    let bluetooth: AVAudioSession.CategoryOptions = .allowBluetooth
#endif
    try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, bluetooth])
    try session.setActive(true)
    // The simulator and some routes have no voice processing; .voiceChat still applies its own.
    try? engine.inputNode.setVoiceProcessingEnabled(true)
    // Spoken replies play through a separate player; keep them at full volume.
    engine.inputNode.voiceProcessingOtherAudioDuckingConfiguration = .init(
      enableAdvancedDucking: false, duckingLevel: .min)
    try startEngine()
    // Route changes (headphones, Bluetooth) stop the engine with a new input format.
    observer = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      do { try self.startEngine() } catch { self.onFailure(error) }
    }
  }

  private func startEngine() throws {
    let input = engine.inputNode
    input.removeTap(onBus: 0)
    engine.stop()
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, let converter = AVAudioConverter(from: format, to: output) else {
      throw CocoaError(.featureUnsupported)
    }
    input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 10), format: format) {
      [weak self] buffer, _ in self?.convert(buffer, with: converter)
    }
    engine.prepare()
    try engine.start()
  }

  private func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter) {
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * output.sampleRate / buffer.format.sampleRate) + 32
    guard let converted = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: capacity) else { return }
    var supplied = false
    var error: NSError?
    converter.convert(to: converted, error: &error) { _, status in
      if supplied {
        status.pointee = .noDataNow
        return nil
      }
      supplied = true
      status.pointee = .haveData
      return buffer
    }
    guard error == nil, converted.frameLength > 0, let samples = converted.int16ChannelData else { return }
    onChunk(Data(bytes: samples[0], count: Int(converted.frameLength) * 2))
  }

  func stop() {
    if let observer { NotificationCenter.default.removeObserver(observer) }
    observer = nil
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    try? engine.inputNode.setVoiceProcessingEnabled(false)
  }
}
