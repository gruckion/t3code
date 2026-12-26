import { useGT } from "gt-react";
import { ChevronDownIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";

import {
  isSoundBlocked,
  isSoundHalted,
  onSoundBlocked,
  onSoundHalted,
  playCue,
  resumeSound,
  retrySound,
  type SoundCue,
  type SoundSettings,
  soundSettings,
  type SoundVolume,
} from "./desktopSound.js";
import { useThemeSoundNow } from "./themeState";

const FIRST_CUES: ReadonlyArray<SoundCue> = ["send", "done", "tool", "compact", "ask", "error"];
const VOLUMES: ReadonlyArray<SoundVolume> = ["low", "medium", "high"];
const isVolume = (value: unknown): value is SoundVolume =>
  VOLUMES.some((volume) => volume === value);

/**
 * Desktop's theme sound control (`Xt` in ce9e6e377): a speaker that turns the open thread's
 * theme sound on or off, with ambience and volume in its menu. It shows only while a theme
 * with sound is open.
 */
export function ModThemeSoundControl() {
  const gt = useGT();
  const sound = useThemeSoundNow();
  const settings = useSyncExternalStore(soundSettings.subscribe, soundSettings.getState);
  const isBlocked = useSyncExternalStore(onSoundBlocked, isSoundBlocked);
  const isHalted = useSyncExternalStore(onSoundHalted, isSoundHalted);
  if (sound === null) return null;
  const isPlaying = settings.isOn && !isBlocked && !isHalted;
  const hasCues = Object.keys(sound.cues).length > 0;
  const turnOn = (change: Partial<SoundSettings>) => {
    const first = FIRST_CUES.find((cue) => sound.cues[cue] !== undefined);
    soundSettings.setState({ isOn: true, ...change });
    resumeSound();
    retrySound();
    if (first !== undefined) playCue(sound, first);
  };
  const label = isPlaying ? gt`Turn off theme sound` : gt`Turn on theme sound`;
  return (
    <div className="flex shrink-0 items-center [-webkit-app-region:no-drag]">
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={label}
        aria-pressed={isPlaying}
        title={label}
        data-theme-sound-toggle=""
        onClick={() => (isPlaying ? soundSettings.setState({ isOn: false }) : turnOn({}))}
      >
        {isPlaying ? <Volume2Icon className="size-3.5" /> : <VolumeXIcon className="size-3.5" />}
      </Button>
      <Menu>
        <MenuTrigger
          render={<Button type="button" size="xs" variant="ghost" />}
          aria-label={gt`Theme sound options`}
        >
          <ChevronDownIcon className="size-3" />
        </MenuTrigger>
        <MenuPopup align="end">
          {sound.ambience !== null && hasCues ? (
            <>
              <MenuCheckboxItem
                checked={settings.playsAmbience}
                closeOnClick={false}
                onCheckedChange={(checked) => soundSettings.setState({ playsAmbience: checked })}
              >
                {gt`Ambience`}
              </MenuCheckboxItem>
              <MenuSeparator />
            </>
          ) : null}
          <MenuGroup>
            <MenuGroupLabel>{gt`Volume`}</MenuGroupLabel>
            <MenuRadioGroup
              value={settings.volume}
              onValueChange={(value) => {
                if (isVolume(value)) turnOn({ volume: value });
              }}
            >
              <MenuRadioItem value="low" closeOnClick={false}>
                {gt`Low`}
              </MenuRadioItem>
              <MenuRadioItem value="medium" closeOnClick={false}>
                {gt`Medium`}
              </MenuRadioItem>
              <MenuRadioItem value="high" closeOnClick={false}>
                {gt`High`}
              </MenuRadioItem>
            </MenuRadioGroup>
          </MenuGroup>
        </MenuPopup>
      </Menu>
    </div>
  );
}
