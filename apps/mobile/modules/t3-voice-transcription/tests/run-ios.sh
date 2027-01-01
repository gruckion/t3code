#!/bin/bash
set -euo pipefail
module_dir=$(cd "$(dirname "$0")/.." && pwd)
sdk=$(xcrun --sdk macosx --show-sdk-path)
compiler=$(xcrun --find swiftc)
output=$(mktemp -d)
trap 'rm -rf "$output"' EXIT
# Compile the real call and push code. Only CallKit, WebRTC, background tasks and the audio helper
# are stubbed. The ring and setup limits are cut to 1 second.
sed -e '/^import CallKit$/d' -e '/^import WebRTC$/d' \
  -e 's/expire(uuid, after: 30)/expire(uuid, after: 1)/' \
  -e 's/expire(uuid, after: 5)/expire(uuid, after: 1)/' \
  -e 's/expire(call.uuid, after: 10)/expire(call.uuid, after: 1)/' \
  -e '/if call.awaitingMedia {/,/else/s/after: 20/after: 1/' \
  -e 's/UIApplication\.shared/BackgroundTasks.shared/' -e 's/\.now() + 5/.now() + 1/' \
  "$module_dir/ios/VoiceCallback.swift" > "$output/VoiceCallback.swift"
"$compiler" -target "$(uname -m)-apple-ios18.0-macabi" -sdk "$sdk" \
  -module-cache-path "$output/module-cache" \
  -F "$sdk/System/iOSSupport/System/Library/Frameworks" \
  "$output/VoiceCallback.swift" "$module_dir/ios/VoicePush.swift" \
  "$module_dir/ios/SiriCall.swift" \
  "$module_dir/tests/ios/stubs.swift" "$module_dir/tests/ios/main.swift" \
  -o "$output/voice-tests"
"$output/voice-tests"
