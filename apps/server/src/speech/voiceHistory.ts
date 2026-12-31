// oxlint-disable effecttsgo/node-builtin-import -- This small, bounded local history is shared by the standalone voice host and the server.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";

export interface VoiceTurn {
  role: "assistant" | "user";
  text: string;
}

export function isVoiceTurn(item: unknown): item is VoiceTurn {
  return (
    typeof item === "object" &&
    item !== null &&
    "role" in item &&
    (item.role === "user" || item.role === "assistant") &&
    "text" in item &&
    typeof item.text === "string" &&
    !!item.text.trim() &&
    item.text.length <= 6000
  );
}

// Bound the UTF-8 payload even for languages with a high token count per character.
export function recentTurns(items: readonly VoiceTurn[]) {
  let budget = 16000;
  const result: VoiceTurn[] = [];
  for (const item of items.slice(-60).reverse()) {
    if (!isVoiceTurn(item)) continue;
    budget -= Buffer.byteLength(item.text);
    if (budget < 0) break;
    result.unshift({ role: item.role, text: item.text });
  }
  return result;
}

export function voiceHistory(stateDir: string, threadId: string) {
  const dir = NodePath.join(stateDir, "voice-companions");
  const file = NodePath.join(
    dir,
    NodeCrypto.createHash("sha256").update(threadId).digest("hex") + ".json",
  );
  const read = () => {
    if (!NodeFS.existsSync(file)) return [];
    const data: unknown = JSON.parse(NodeFS.readFileSync(file, "utf8"));
    return Array.isArray(data) ? recentTurns(data) : [];
  };
  return {
    read,
    append(turn: VoiceTurn) {
      const items = recentTurns([...read(), turn]);
      NodeFS.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const temp = file + "." + NodeCrypto.randomUUID();
      try {
        NodeFS.writeFileSync(temp, JSON.stringify(items), { mode: 0o600, flag: "wx" });
        NodeFS.renameSync(temp, file);
      } finally {
        NodeFS.rmSync(temp, { force: true });
      }
    },
  };
}
