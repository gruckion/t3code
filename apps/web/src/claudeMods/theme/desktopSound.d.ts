export type SoundCue = "send" | "tool" | "compact" | "done" | "ask" | "error" | "click";

declare const soundPatch: unique symbol;
/** One cue's or the ambience's synth patch, as the parser checked it. */
export type SoundPatch = { readonly [soundPatch]: true };

export interface ThemeSound {
  readonly ambience: SoundPatch | null;
  readonly cues: Partial<Record<SoundCue, SoundPatch>>;
}

export type SoundVolume = "low" | "medium" | "high";

export interface SoundSettings {
  readonly isOn: boolean;
  readonly playsAmbience: boolean;
  readonly volume: SoundVolume;
}

/** The parsed sound, or why the sound is refused. */
export function parseThemeSound(value: unknown): ThemeSound | string;
/** Plays a cue now; `pan` is 0 (left) to 1 (right). True when it plays or waits on its render. */
export function playCue(sound: ThemeSound, cue: SoundCue, pan?: number): boolean;
/** Plays a `done`, `error` or `ask` cue at most once a second across windows. */
export function playMoment(sound: ThemeSound, cue: SoundCue): void;
/** Holds the ambience while the returned release is not called. */
export function holdAmbience(patch: SoundPatch): () => void;
export function loadCues(sound: ThemeSound): void;
export function setSoundVolume(volume: number): void;
export function hushCues(): void;
export function stopSound(): void;
export function resumeSound(): void;
export function retrySound(): void;
export function isSoundBlocked(): boolean;
export function onSoundBlocked(listener: () => void): () => void;
export function isSoundHalted(): boolean;
export function onSoundHalted(listener: () => void): () => void;

export const soundSettings: {
  getState(): SoundSettings;
  setState(patch: Partial<SoundSettings>): void;
  subscribe(listener: () => void): () => void;
};
export const SOUND_VOLUMES: Readonly<Record<SoundVolume, number>>;
