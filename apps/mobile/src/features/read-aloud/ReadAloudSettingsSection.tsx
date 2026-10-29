import {
  AuthSettingsWriteScope,
  READ_ALOUD_SPEEDS,
  type ReadAloudEnvironmentKeys,
  type ReadAloudSettings,
} from "@t3tools/contracts";
import { useState } from "react";
import { View } from "react-native";

import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { cn } from "../../lib/cn";
import { useEnvironmentsWithScope } from "../../state/session";
import { SettingsSection } from "../settings/components/SettingsSection";
import { useSettingsEnvironmentFilter } from "../settings/settings-environment-filter";
import { resolveMobileSettingsTargets } from "../settings/settings-scoped-server";
import { useSettingsWriter } from "../settings/useSettingsWriter";
import { setReadAloudPlaybackRate } from "./readAloudSession";

type KeyField = "elevenLabsApiKey" | "jevApiKey";

// A saved secret reaches clients only as a redaction marker, so any value means saved.
function keyStatus(
  settings: ReadAloudSettings,
  environmentKeys: ReadAloudEnvironmentKeys,
  field: KeyField,
) {
  if (settings[field] !== "") return "saved";
  return environmentKeys[field] ? "from the server environment" : "missing";
}

/** Speed is editable here; keys are only shown, since entering them belongs on web or desktop. */
export function ReadAloudSettingsSection() {
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const targets = selectedTargets.filter(
    (target) => target.serverConfig.readAloudEnvironmentKeys !== undefined,
  );
  const writable = useEnvironmentsWithScope(targets, AuthSettingsWriteScope);
  const writeSettings = useSettingsWriter();
  const [pending, setPending] = useState(false);
  if (targets.length === 0) return null;

  const speeds = new Set(targets.map((target) => target.serverConfig.settings.readAloud.speed));
  const [uniformSpeed] = speeds;
  const selectedSpeed = speeds.size === 1 ? uniformSpeed : null;
  const canWrite = targets.every((target) => writable.has(target.environmentId));

  return (
    <View className="mt-3 gap-6">
      <SettingsSection
        title="Read aloud speed"
        footer="Cached audio is reused at every speed. Hold a reply's speaker button to generate fresh audio."
      >
        {READ_ALOUD_SPEEDS.map((option, index) => (
          <ListChoiceRow
            key={option.value}
            label={`${option.label} (${option.playbackRate}×)`}
            selected={selectedSpeed === option.value}
            separated={index > 0}
            disabled={!canWrite || pending}
            onPress={() => {
              setReadAloudPlaybackRate(option.playbackRate);
              setPending(true);
              void writeSettings(
                resolveMobileSettingsTargets(targets, null),
                targets.map((target) => ({
                  environmentId: target.environmentId,
                  patch: { readAloud: { speed: option.value } },
                })),
              ).finally(() => setPending(false));
            }}
          />
        ))}
      </SettingsSection>
      <SettingsSection
        title="Read aloud keys"
        footer="Read aloud needs an ElevenLabs key and a Jev key. Add them in T3 Code on the web or desktop, under Settings → Chat → Read aloud."
      >
        {targets.map((target, index) => {
          const settings = target.serverConfig.settings.readAloud;
          const environmentKeys = target.serverConfig.readAloudEnvironmentKeys;
          if (environmentKeys === undefined) return null;
          const elevenLabs = keyStatus(settings, environmentKeys, "elevenLabsApiKey");
          const jev = keyStatus(settings, environmentKeys, "jevApiKey");
          return (
            <View
              key={target.environmentId}
              accessible
              className={cn("bg-grouped-card", index > 0 && "border-t border-border-subtle")}
            >
              <ListRowLayout
                label={target.label}
                description={`ElevenLabs key ${elevenLabs} · Jev key ${jev}`}
                detail={elevenLabs !== "missing" && jev !== "missing" ? "Ready" : "Not set up"}
              />
            </View>
          );
        })}
      </SettingsSection>
    </View>
  );
}
