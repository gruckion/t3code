const LEAD_IN =
  "there we go|here we go|all right|alright|right|okay|ok|great|perfect|cool|good|thanks|thank you|hey|hi|hello|yes|yeah|so|now|well|um|uh|please";
const COMMAND =
  "(?:(?:can|could|would|will) you )?(?:please )?(?:(?:transfer|move|switch|send|hand off) (?:this|the|my) (?:live voice |voice )?(?:call|conversation|chat)|(?:transfer|switch)(?: me)?) (?:over )?to (?:my |the )?(mac(?:book(?: pro| air)?)?|desktop|iphone|phone)";
const FOLLOW_UP =
  "please|right now|now|for me|thanks|thank you|are you doing (?:it|that)|are you on it";
const REQUEST = new RegExp(`^(?:(?:${LEAD_IN}) )*${COMMAND}(?: (?:${FOLLOW_UP}))*$`);

// Only a direct request in the current spoken turn may start another device's microphone.
// Every word must be known. An unknown word can make it a quote, a condition or a cancellation.
export function voiceTransferTarget(text: string): "mac" | "iphone" | undefined {
  const command = text
    .toLowerCase()
    .replace(/[,.!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = REQUEST.exec(command);
  if (!match) return undefined;
  return match[1]?.endsWith("phone") ? "iphone" : "mac";
}
