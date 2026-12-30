import {
  activeVoicePhrase,
  fetchVoiceNote,
  type VoiceNote,
} from "@t3tools/client-runtime/voice-note";
import { msg } from "gt-i18n";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { useAppForeground } from "../../lib/screenState.ts";
import { copyText } from "../../platform/native.ts";
import { createAudioPlayer, type AudioPlayerStatus } from "../../ui/AudioPlayer.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { formatVoiceElapsed } from "../voice/voiceInputPresentation.ts";

export function VoiceNoteBubble(props: {
  readonly url: string;
  readonly duration: number;
  readonly maxWidth: number;
  readonly open: () => void;
}) {
  const m = useMessages();
  const [note, setNote] = useState<VoiceNote | null | undefined>();
  const [status, setStatus] = useState<AudioPlayerStatus>();
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const foreground = useAppForeground();
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetchVoiceNote(props.url, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setNote(result);
      },
      () => {
        if (!controller.signal.aborted) setNote(null);
      },
    );
    return () => {
      controller.abort();
      player.current?.setOnStatus(undefined);
      player.current?.pause();
      player.current?.release();
      player.current = null;
    };
  }, [props.url]);
  useEffect(() => {
    if (!foreground) {
      pending.current = false;
      player.current?.pause();
    }
  }, [foreground]);
  const play = (start?: number) => {
    if (status?.error) return props.open();
    if (!player.current) {
      const audio = createAudioPlayer();
      player.current = audio;
      pending.current = true;
      audio.setOnStatus((next) => {
        if (player.current !== audio) return;
        setStatus(next);
        if (pending.current && next.isLoaded) {
          pending.current = false;
          if (start !== undefined) audio.seek(start);
          audio.play();
        }
      });
      audio.load(props.url);
    } else if (start === undefined && status?.playing) player.current.pause();
    else {
      if (start !== undefined || status?.didJustFinish) player.current.seek(start ?? 0);
      player.current.play();
    }
  };
  const time = status?.didJustFinish ? 0 : (status?.currentTime ?? 0);
  const current = note && (status?.playing || time > 0) ? activeVoicePhrase(note, time) : -1;
  return (
    <View
      layout={{ width: Math.min(420, props.maxWidth), gap: 8, padding: 14 }}
      style={{ background: "#356ef9", cornerRadius: 19 }}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Pressable
          accessibilityTitle={m(status?.playing ? msg("Pause audio") : msg("Play audio"))}
          onPress={() => play()}
          layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          style={{ background: "#ffffff", cornerRadius: 20 }}
        >
          <Icon name={status?.playing ? "pause.fill" : "play.fill"} size={18} color="#3164ed" />
        </Pressable>
        <Pressable
          layout={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}
          onPress={props.open}
        >
          <Icon name="waveform" size={20} color="#ffffff" />
          <Text fontSize={12} color="#ffffff">
            {formatVoiceElapsed(time)} / {formatVoiceElapsed(props.duration)}
          </Text>
        </Pressable>
        {note ? (
          <Pressable
            accessibilityTitle={m(msg("Copy message"))}
            onPress={() => copyText(note.phrases.map((p) => p.text).join(" "))}
            layout={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="doc.on.doc" size={17} color="#e4edff" />
          </Pressable>
        ) : null}
      </View>
      {note ? (
        note.phrases.map((phrase, index) => (
          <Pressable
            key={`${phrase.start}:${phrase.text}`}
            onPress={() => play(phrase.start)}
            layout={{ padding: 3 }}
            style={{ background: index === current ? "#ffffff38" : "transparent", cornerRadius: 4 }}
          >
            <Text fontSize={16} color="#ffffff">
              {phrase.text}
            </Text>
          </Pressable>
        ))
      ) : note === undefined ? (
        <Text fontSize={14} color="#ffffff">
          {m(msg("Transcribing"))}
        </Text>
      ) : null}
    </View>
  );
}
