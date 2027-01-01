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

  init() {
    CXProvider.reported = []
    CXProvider.ended = []
    CXProvider.refusal = nil
  }
  func loadJavaScript(_ audio: LiveVoiceAudio? = nil) {
    callback.attach(
      audio ?? self.audio, onAction: { self.actions.append(describe($0)) },
      onPush: { self.pushes.append(describe($0)) })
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
    expect(action.fulfilled, "the answer is accepted")
    callback.provider(provider, didActivate: AVAudioSession.sharedInstance())
  }
  func hangUp(_ id: UUID) { callback.provider(provider, perform: CXEndCallAction(call: id)) }
  var pending: String? { callback.takePendingPush().map(describe) }
}

let uuid = UUID()
let id = uuid.uuidString.lowercased()

// JavaScript is loaded: the push rings, then the normal call actions work.
var phone = Phone()
phone.loadJavaScript()
phone.push(id)
expect(phone.pushes == ["ringing \(id)"] && phone.pending == "ringing \(id)", "the push rings")
phone.answer(uuid)
phone.callback.provider(phone.provider, perform: CXSetMutedCallAction(call: uuid))
phone.hangUp(uuid)
expect(phone.pushes == ["ringing \(id)", "answer \(id)", "end \(id)"], "push events: \(phone.pushes)")
expect(phone.actions == ["answer \(id)", "mute \(id)", "end \(id)"], "actions: \(phone.actions)")

// Cold launch: the answer waits for JavaScript, and the call stays up.
phone = Phone()
phone.push(id)
phone.answer(uuid)
phone.loadJavaScript()
expect(phone.pending == "answer \(id)", "JavaScript finds the cold answer")
expect(phone.audio.systemCall, "the audio helper knows about the cold call")
expect(CXProvider.ended.isEmpty, "loading JavaScript does not end the call")
phone.callback.end(id)
expect(phone.pending == nil && !phone.audio.systemCall, "the app can end a pushed call")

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
