import {
  READ_ALOUD_DEFAULT_MODEL_ID,
  READ_ALOUD_DEFAULT_VOICE_ID,
  READ_ALOUD_SPEEDS,
  type ReadAloudSettings as ReadAloudSettingsValue,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { CheckIcon } from "lucide-react";

import { setReadAloudPlaybackRate } from "../../readAloud/readAloudPlayer";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { AdvancedSettings } from "./AdvancedSettings";
import { SecretInput } from "./SecretInput";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { searchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

type SecretField = "elevenLabsApiKey" | "jevApiKey" | "llmApiKey";
type ReadAloudPatch = {
  -readonly [K in keyof ReadAloudSettingsValue]?: ReadAloudSettingsValue[K];
};

export function ReadAloudSettingsSection() {
  const settings = useScopedSettings((value) => value.readAloud);
  const updateSettings = useUpdateScopedSettings();
  const update = <K extends keyof ReadAloudSettingsValue>(
    field: K,
    value: ReadAloudSettingsValue[K],
  ) => {
    const patch: ReadAloudPatch = {};
    patch[field] = value;
    updateSettings({ readAloud: patch });
  };
  const defaults = DEFAULT_UNIFIED_SETTINGS.readAloud;
  const environmentKeys = useSettingsScope().environment?.serverConfig?.readAloudEnvironmentKeys;

  // A saved secret reaches clients only as a redaction marker, so any value means "configured".
  const secretRow = (
    field: SecretField,
    variable: string,
    title: string,
    description: string,
    searchId?: Parameters<typeof searchableSetting>[0],
  ) => {
    const fromEnvironment = environmentKeys?.[field] === true;
    const saved = settings[field] !== "";
    return (
      <SettingsRow
        {...(searchId ? searchableSetting(searchId) : {})}
        title={title}
        description={
          fromEnvironment
            ? `${description} ${saved ? `Overrides ${variable} on the server.` : `Using ${variable} from the server environment.`}`
            : `${description} Falls back to ${variable} on the server.`
        }
        serverScoped
        resetAction={
          settings[field] !== "" ? (
            <SettingResetButton label={title} onClick={() => update(field, "")} />
          ) : null
        }
        control={
          <SecretInput
            size="sm"
            className="w-full sm:w-72"
            configured={saved}
            {...(fromEnvironment ? { placeholder: `Using ${variable}` } : {})}
            value=""
            onCommit={(next) => {
              if (next.trim() !== "") update(field, next.trim());
            }}
            aria-label={title}
          />
        }
      />
    );
  };

  const textRow = (
    field: "voiceId" | "modelId" | "llmBaseUrl" | "llmModel",
    title: string,
    description: string,
    placeholder: string,
    searchId?: Parameters<typeof searchableSetting>[0],
  ) => (
    <SettingsRow
      {...(searchId ? searchableSetting(searchId) : {})}
      title={title}
      description={description}
      serverScoped
      resetAction={
        settings[field] !== defaults[field] ? (
          <SettingResetButton label={title} onClick={() => update(field, defaults[field])} />
        ) : null
      }
      control={
        <DraftInput
          size="sm"
          className="w-full sm:w-72"
          value={settings[field]}
          onCommit={(next) => update(field, next.trim())}
          placeholder={placeholder}
          spellCheck={false}
          aria-label={title}
        />
      }
    />
  );

  const speedLabel = READ_ALOUD_SPEEDS.find((option) => option.value === settings.speed)?.label;

  return (
    <SettingsSection id="read-aloud" title="Read aloud">
      {secretRow(
        "elevenLabsApiKey",
        "ELEVENLABS_API_KEY",
        "ElevenLabs API key",
        "Generates the speech.",
        "read-aloud-keys",
      )}
      {secretRow(
        "jevApiKey",
        "TYPESAFE_API_KEY",
        "Jev API key",
        "TypeSafe Jev key that decides how hashes and code are spoken.",
      )}
      <SettingsRow
        {...searchableSetting("read-aloud-speed")}
        title="Speed"
        description="Playback speed. Cached audio is reused at every speed."
        serverScoped
        resetAction={
          settings.speed !== defaults.speed ? (
            <SettingResetButton
              label="read aloud speed"
              onClick={() => {
                update("speed", defaults.speed);
                setReadAloudPlaybackRate(1);
              }}
            />
          ) : null
        }
        control={
          <Select
            value={settings.speed}
            onValueChange={(value) => {
              const option = READ_ALOUD_SPEEDS.find((candidate) => candidate.value === value);
              if (!option) return;
              update("speed", option.value);
              setReadAloudPlaybackRate(option.playbackRate);
            }}
          >
            <SelectTrigger size="sm" className="w-auto min-w-0" aria-label="Read aloud speed">
              <SelectValue>{speedLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {READ_ALOUD_SPEEDS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  <span className="flex items-center justify-between gap-4">
                    {option.label} ({option.playbackRate}×)
                    {settings.speed === option.value && <CheckIcon aria-hidden="true" />}
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <AdvancedSettings targetIds={[searchableSetting("read-aloud-voice").id]}>
        {textRow(
          "voiceId",
          "Voice ID",
          "ElevenLabs voice. Empty uses ELEVENLABS_VOICE_ID, then Charlie.",
          READ_ALOUD_DEFAULT_VOICE_ID,
          "read-aloud-voice",
        )}
        {textRow(
          "modelId",
          "Model ID",
          "ElevenLabs model. Empty uses ELEVENLABS_MODEL_ID, then the default.",
          READ_ALOUD_DEFAULT_MODEL_ID,
        )}
        {secretRow(
          "llmApiKey",
          "OPENAI_API_KEY",
          "Narration API key",
          "OpenAI-compatible key that turns tables and code into prose. Without it they are read as written.",
        )}
        {textRow(
          "llmModel",
          "Narration model",
          "Model for table and code narration. Narration is off until this is set.",
          "Not set",
        )}
        {textRow(
          "llmBaseUrl",
          "Narration base URL",
          "OpenAI-compatible API base URL.",
          "https://api.openai.com/v1",
        )}
      </AdvancedSettings>
    </SettingsSection>
  );
}
