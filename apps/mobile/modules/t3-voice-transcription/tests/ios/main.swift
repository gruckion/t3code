import AVFoundation
import Foundation

func expect(_ condition: Bool, _ message: String, line: UInt = #line) {
  guard !condition else { return }
  print("FAILED line \(line): \(message)")
  exit(1)
}

func describe(_ event: VoiceCallback.Event) -> String {
  ["action", "id", "status"].compactMap { event[$0] }.joined(separator: " ")
}

/// One app process: a fresh call object, and JavaScript that may attach later.
final class Phone {
  let callback = VoiceCallback()
  let provider = CXProvider(configuration: CXProviderConfiguration())
  let audio = LiveVoiceAudio()
  var pushes: [String] = []
  var actions: [String] = []
  var liveEnds: [String] = []
  var starts: [String] = []
  var mutes: [String] = []

  init() {
    CXProvider.reported = []
    CXProvider.ended = []
    CXProvider.refusal = nil
    CXProvider.connected = []
    CXCallController.requested = []
    CXCallController.last = nil
    CXCallController.refusal = nil
  }
  func loadJavaScript(_ audio: LiveVoiceAudio? = nil) {
    callback.attach(
      audio ?? self.audio, onAction: { self.actions.append(describe($0)) },
      onPush: { self.pushes.append(describe($0)) }, onLiveEnd: { self.liveEnds.append($0) })
  }
  func push(_ id: String?) {
    var completed = 0
    let before = CXProvider.reported.count
    callback.receivePush(id) { completed += 1 }
    expect(CXProvider.reported.count == before + 1, "a push reports a call before it returns")
    let limit = Date().addingTimeInterval(2)
    while completed == 0, Date() < limit { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    expect(completed == 1, "a push completes once")
  }
  func answer(_ id: UUID) {
    let action = CXAnswerCallAction(call: id)
    callback.provider(provider, perform: action)
    expect(!action.fulfilled, "answer waits for a media connection")
    expect(!RTCAudioSession.sharedInstance().isAudioEnabled, "microphone waits for activation")
    var connected = false
    callback.mediaConnected(id.uuidString) { connected = $0 == nil }
    expect(action.fulfilled && !connected, "the peer is ready but audio still waits for CallKit")
    callback.provider(provider, didActivate: AVAudioSession.sharedInstance())
    expect(connected && RTCAudioSession.sharedInstance().isAudioEnabled, "CallKit activates audio")
  }
  func start(_ id: String) {
    callback.start(id) { self.starts.append($0 == nil ? "started" : "failed") }
  }
  /// The system accepts the start request.
  func accept(_ id: UUID) {
    let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: ""))
    callback.provider(provider, perform: action)
    expect(action.fulfilled, "the start is accepted")
  }
  func mute(_ id: String, _ muted: Bool) {
    callback.setMuted(id, muted) { self.mutes.append($0 == nil ? "applied" : "failed") }
  }
  /// The system performs the mute change that the app asked for.
  func performMute() -> Bool? {
    guard let action = CXCallController.last as? CXSetMutedCallAction else { return nil }
    callback.provider(provider, perform: action)
    return action.isMuted
  }
  func activate() { callback.provider(provider, didActivate: AVAudioSession.sharedInstance()) }
  func deactivate() { callback.provider(provider, didDeactivate: AVAudioSession.sharedInstance()) }
  func waitForStart() {
    let limit = Date().addingTimeInterval(4)
    while starts.isEmpty, Date() < limit { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
  }
  func hangUp(_ id: UUID) { callback.provider(provider, perform: CXEndCallAction(call: id)) }
  var pending: String? { callback.takePendingPush().map(describe) }
}

let uuid = UUID()
let id = uuid.uuidString.lowercased()

let rtc = RTCAudioSession.sharedInstance()
let declined = Phone()
declined.loadJavaScript()
let beforeRinging = BackgroundTasks.shared.running
declined.push(id)
let ringingTasks = BackgroundTasks.shared.running.subtracting(beforeRinging)
expect(ringingTasks.count == 1, "locked ring can wake JavaScript")
expect(declined.callback.prepare(id), "a ringing push can negotiate")
expect(!declined.callback.prepare(id), "only prepare once")
expect(rtc.useManualAudio && !rtc.isAudioEnabled, "ringing cannot use the audio unit")
declined.hangUp(uuid)
expect(BackgroundTasks.shared.running.isDisjoint(with: ringingTasks), "decline releases the ringing task")
expect(!rtc.useManualAudio && !declined.callback.prepare(id), "declining releases audio")

// JavaScript is loaded: the push rings, then the normal call actions work.
var phone = Phone()
phone.loadJavaScript()
phone.push(id)
expect(phone.pushes == ["ringing \(id)"] && phone.pending == "ringing \(id)", "the push rings")
expect(phone.callback.prepare(id), "warm an incoming call")
phone.answer(uuid)
phone.callback.provider(phone.provider, perform: CXSetMutedCallAction(call: uuid, muted: true))
phone.hangUp(uuid)
expect(phone.pushes == ["ringing \(id)", "answer \(id)", "end \(id)"], "push events: \(phone.pushes)")
expect(phone.actions == ["answer \(id)", "mute \(id)", "end \(id)"], "actions: \(phone.actions)")

// Cold launch: the answer waits for JavaScript, and the call stays up.
phone = Phone()
phone.push(id)
phone.answer(uuid)
phone.loadJavaScript()
expect(phone.pending == "answer \(id)", "JavaScript finds the cold answer")
let timestamps = phone.callback.takePendingPush()
for stage in ["incomingAt", "ringingAt", "answerAt"] {
  expect(Int64(timestamps?[stage] ?? "") != nil, "cold launch retains \(stage)")
}
expect(phone.audio.systemCall, "the audio helper knows about the cold call")
expect(CXProvider.ended.isEmpty, "loading JavaScript does not end the call")
phone.callback.end(id)
expect(phone.pending == nil && !phone.audio.systemCall, "the app can end a pushed call")

// A locked answer must wake signaling before activation, even if the UI never loads.
phone = Phone()
let priorTasks = BackgroundTasks.shared.running
phone.push(id)
let pendingAnswer = CXAnswerCallAction(call: uuid)
phone.callback.provider(phone.provider, perform: pendingAnswer)
expect(phone.pending == "answer \(id)" && !pendingAnswer.fulfilled, "signaling starts on answer")
expect(BackgroundTasks.shared.running.count == priorTasks.count + 1, "setup can run locked")
phone.callback.provider(phone.provider, timedOutPerforming: pendingAnswer)
expect(BackgroundTasks.shared.running == priorTasks, "timed-out setup releases its background task")
expect(phone.pending == "end \(id) failed", "a timed-out answer is closed")
phone.callback.mediaConnected(id) { expect($0 != nil, "a late peer cannot revive the call") }

// Cold decline: reported once.
phone = Phone()
phone.push(id)
phone.hangUp(uuid)
expect(phone.pending == "end \(id) declined" && phone.pending == nil, "a cold decline is read once")

// A reload keeps a ringing push, and ends a call that JavaScript already took.
phone = Phone()
phone.loadJavaScript()
phone.push(id)
let reloaded = LiveVoiceAudio()
phone.loadJavaScript(reloaded)
phone.callback.detach(phone.audio)
expect(CXProvider.ended.isEmpty && phone.pending == "ringing \(id)", "a reload keeps the ring")
phone.answer(uuid)
expect(phone.pushes.last == "answer \(id)", "the new JavaScript receives the answer")
phone.callback.detach(reloaded)
expect(CXProvider.ended.map(\.id) == [uuid], "a reload ends an answered call")

// Focus can refuse the call.
phone = Phone()
phone.loadJavaScript()
CXProvider.refusal = CXErrorCodeIncomingCallError(code: .filteredByDoNotDisturb)
phone.push(id)
CXProvider.refusal = CXErrorCodeIncomingCallError(code: .unknown)
phone.push(id)
expect(phone.pushes == ["end \(id) blocked", "end \(id) failed"], "refused: \(phone.pushes)")

// Nobody answers before the ring times out.
phone = Phone()
phone.loadJavaScript()
phone.push(id)
let deadline = Date().addingTimeInterval(5)
while phone.pushes.count < 2, Date() < deadline {
  RunLoop.main.run(until: Date().addingTimeInterval(0.1))
}
expect(phone.pushes.last == "end \(id) missed", "a call that nobody answers is missed")
expect(CXProvider.ended.map(\.reason) == [.unanswered], "CallKit stops the ring")

// A second push, a repeat and a bad payload are reported, and do not disturb the active call.
phone = Phone()
phone.loadJavaScript()
phone.push(id)
phone.answer(uuid)
phone.push(id)
expect(CXProvider.ended.isEmpty, "a repeated push keeps the call")
let other = UUID()
phone.push(other.uuidString)
expect(CXProvider.ended.map(\.id) == [other], "only the second call ends")
expect(phone.pushes.last == "end \(other.uuidString) failed", "the second call reports its end")
expect(phone.pending == "answer \(id)", "the active call stays readable")
phone.push(nil)
phone.push("not-a-uuid")
expect(CXProvider.ended.count == 3 && phone.audio.systemCall, "a bad payload ends at once")

// A direct call sends no push event.
phone = Phone()
phone.loadJavaScript()
phone.callback.show(id) { _ in }
phone.answer(uuid)
expect(phone.actions == ["answer \(id)"], "a direct call still works")
expect(phone.pushes.isEmpty && phone.pending == nil, "a direct call is not a push")

// A call started in the app gets the system UI, without ringing or an answer event.
phone = Phone()
phone.loadJavaScript()
phone.start(id)
phone.accept(uuid)
expect(phone.starts.isEmpty && rtc.useManualAudio && !rtc.isAudioEnabled, "audio waits for CallKit")
phone.activate()
expect(phone.starts == ["started"] && rtc.isAudioEnabled, "the start completes with active audio")
expect(CXProvider.connected == [uuid], "the call duration starts")
expect(CXProvider.reported.isEmpty && phone.actions.isEmpty, "a started call does not ring")
phone.callback.provider(phone.provider, perform: CXSetMutedCallAction(call: uuid, muted: true))
expect(phone.actions == ["mute \(id)"], "the system mute button reaches JavaScript")
phone.hangUp(uuid)
phone.deactivate()
expect(phone.liveEnds == [id] && phone.actions.count == 1, "a system hang-up ends the live call once")
expect(!rtc.useManualAudio && !phone.audio.systemCall, "a hang-up gives the audio back to WebRTC")

// The app hangs up: the system call ends and no event comes back. A callback can then ring.
phone.start(id)
phone.accept(uuid)
phone.activate()
phone.callback.end(id)
phone.deactivate()
expect(CXProvider.ended.map(\.id) == [uuid] && phone.liveEnds == [id], "the app ends a started call")
phone.callback.show(other.uuidString) { _ in }
expect(CXProvider.reported == [other], "a callback rings after the call")

// An answered callback already has a system call.
phone.answer(other)
phone.start(id)
expect(phone.starts.last == "failed" && CXCallController.requested.count == 2, "no second call")
expect(CXProvider.ended.count == 1, "the answered callback stays up")
phone.callback.end(other.uuidString)
phone.deactivate()

// The system refuses the call, or never activates audio: WebRTC keeps its own audio, with no end.
phone = Phone()
phone.loadJavaScript()
CXCallController.refusal = CXErrorCodeIncomingCallError(code: .unknown)
phone.start(id)
phone.waitForStart()
expect(phone.starts == ["failed"] && phone.liveEnds.isEmpty, "a refused start only rejects")
phone = Phone()
phone.loadJavaScript()
phone.start(id)
phone.accept(uuid)
phone.waitForStart()
expect(phone.starts == ["failed"] && phone.liveEnds.isEmpty, "a stalled start only rejects")
expect(!rtc.useManualAudio && !phone.audio.systemCall, "a stalled start gives the audio back")

// A hang-up during the start ends the live call. A reload ends a started call.
phone = Phone()
phone.loadJavaScript()
phone.callback.start(id) { error in
  expect(phone.liveEnds == [id], "JavaScript hears the hang-up before the start completes")
  phone.starts.append(error == nil ? "started" : "failed")
}
phone.accept(uuid)
phone.hangUp(uuid)
expect(phone.liveEnds == [id] && phone.starts == ["started"], "an early hang-up is not a failed start")
phone.start(id)
phone.accept(uuid)
phone.activate()
phone.callback.detach(phone.audio)
expect(CXProvider.ended.map(\.id) == [uuid] && !rtc.useManualAudio, "a reload ends a started call")

// Mute in the app reaches CallKit without an echo, for a started call and an answered callback.
for outgoing in [true, false] {
  phone = Phone()
  phone.loadJavaScript()
  if outgoing {
    phone.start(id)
    phone.mute(id, true)
    expect(phone.mutes == ["applied"] && CXCallController.requested.count == 1, "too early to mute")
    phone.accept(uuid)
    phone.activate()
  } else {
    phone.callback.show(id) { _ in }
    phone.answer(uuid)
  }
  phone.mutes = []
  phone.actions = []
  phone.mute(id, true)
  expect(phone.mutes.isEmpty, "the change waits for CallKit")
  // A system press that crosses the app's request is still reported.
  phone.callback.provider(phone.provider, perform: CXSetMutedCallAction(call: uuid, muted: false))
  expect(phone.actions == ["unmute \(id)"] && phone.mutes.isEmpty, "the system press is separate")
  expect(phone.performMute() == true && phone.mutes == ["applied"], "the lock screen shows mute")
  phone.mute(id, false)
  expect(phone.performMute() == false && phone.mutes.count == 2, "the lock screen shows live")
  expect(phone.actions.count == 1, "app changes send no event back")

  CXCallController.refusal = CXErrorCodeIncomingCallError(code: .unknown)
  phone.mute(id, true)
  RunLoop.main.run(until: Date().addingTimeInterval(0.05))
  expect(phone.mutes.last == "failed", "a refused change is reported")
  CXCallController.refusal = nil

  let requests = CXCallController.requested.count
  phone.mute(other.uuidString, true)
  expect(CXCallController.requested.count == requests, "another call's mute is ignored")
  phone.mute(id, true)
  phone.hangUp(uuid)
  expect(phone.mutes.count == 5 && phone.mutes.last == "applied", "a hang-up settles the change")
  _ = phone.performMute()
  expect(phone.actions.filter { $0.hasPrefix("mute") }.isEmpty, "a late change does nothing")
  phone.deactivate()
}

// A system hang-up gives JavaScript a short time to finish while the phone is locked.
RunLoop.main.run(until: Date().addingTimeInterval(1.2))
expect(BackgroundTasks.shared.running.isEmpty, "the time after a hang-up is bounded")
phone.callback.show(id) { _ in }
phone.answer(uuid)
phone.hangUp(uuid)
expect(BackgroundTasks.shared.running.count == 1, "a hang-up keeps the app running")
phone.deactivate()

// Push stays off without the entitlement.
func profile(_ entitlements: String) -> Data {
  Data([0x30, 0x82, 0xff]) + Data("""
    <?xml version="1.0" encoding="UTF-8"?>
    <plist version="1.0"><dict><key>Entitlements</key><dict>\(entitlements)</dict></dict></plist>
    """.utf8) + Data([0x00, 0xfe])
}
expect(
  VoicePush.allowsPush(profile("<key>aps-environment</key><string>development</string>")),
  "an entitled profile allows push")
expect(!VoicePush.allowsPush(profile("")), "a profile without the entitlement does not")
expect(!VoicePush.allowsPush(Data([1, 2, 3])), "an unreadable profile does not")
VoicePush.shared.start()
var tokens: [String?] = []
VoicePush.shared.token { tokens.append($0) }
expect(tokens == [nil], "the token is null at once when push is off")
print("Voice callback tests passed")
