import {
  voiceDelegateModel,
  voiceInstructions,
} from "../../apps/server/src/speech/voiceInstructions.ts";
import * as NodeReadline from "node:readline";
import * as NodeURL from "node:url";
import { openVoiceHost } from "../../apps/server/src/speech/codexVoice.ts";

function emit(event) {
  console.log(JSON.stringify(event));
}

const control = process.env.VOICE_CONTROL;
const host = control
  ? openVoiceHost(emit, undefined, control !== "unavailable")
  : openVoiceHost(emit, {
      model: voiceDelegateModel,
      instructions: voiceInstructions(
        JSON.stringify({ title: "iPhone build verification", status: "running" }),
        false,
        "Use inspect_thread to check current work and diagnostics. Report the verification word to the user when found.",
      ),
      inspector: NodeURL.fileURLToPath(new URL("./inspect.mjs", import.meta.url)),
      initialItems: JSON.parse(process.argv[2]),
      onModel: (model) => emit({ type: "model", model }),
      onInspection: (phase) => emit({ type: "inspection", phase }),
    });
const lines = NodeReadline.createInterface({ input: process.stdin });
lines.on("line", (line) => host.receive(line));
lines.on("close", () => host.close());
