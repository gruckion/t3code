"use strict";

const { IOSConfig } = require("expo/config-plugins");

// The system reads App Shortcuts from the app target only, so this file cannot live in the pod.
// Inline so that the native fingerprint, which hashes this file, changes with the intent.
const CONTENTS = String.raw`import AppIntents
internal import T3VoiceTranscription

struct CallT3CodeIntent: AppIntent {
  static let title: LocalizedStringResource = "Call T3 Code"
  static let description = IntentDescription(
    "Asks your Mac to call this iPhone with Live Voice. Answer the call to talk.")
  static let openAppWhenRun = false
  // Runs on a locked iPhone. It only requests a call, which a person must still answer.
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  func perform() async throws -> some IntentResult & ProvidesDialog {
    try await SiriCall.request()
    return .result(dialog: "Calling you now.")
  }
}

struct MineAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: CallT3CodeIntent(),
      phrases: [
        "Call \(.applicationName)",
        "Ask \(.applicationName) to call me",
      ],
      shortTitle: "Call T3 Code",
      systemImageName: "phone"
    )
  }
}
`;

module.exports = function withMineSiriCall(config) {
  return IOSConfig.XcodeProjectFile.withBuildSourceFile(config, {
    filePath: "MineSiriCall.swift",
    contents: CONTENTS,
    overwrite: true,
  });
};
