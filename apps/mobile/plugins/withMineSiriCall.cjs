"use strict";

const { IOSConfig } = require("expo/config-plugins");

// The system reads App Shortcuts from the app target only, so this file cannot live in the pod.
// Inline so that the native fingerprint, which hashes this file, changes with the intent.
const CONTENTS = String.raw`import AppIntents
internal import T3VoiceTranscription

struct CallT3CodeIntent: AppIntent {
  static let title: LocalizedStringResource = "Call T3 Code"
  static let description = IntentDescription(
    "Starts a Live Voice call with T3 Code. Works while the iPhone is locked.")
  static let openAppWhenRun = false
  // The call must start on a locked iPhone, so anyone who can use Siri there can start it.
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  func perform() async throws -> some IntentResult {
    try await SiriCall.request()
    // No dialog: Siri would speak over the start of the call.
    return .result()
  }
}

struct MineAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: CallT3CodeIntent(),
      phrases: [
        "Call \(.applicationName)",
        "Talk to \(.applicationName)",
        "Start Live Voice in \(.applicationName)",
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
