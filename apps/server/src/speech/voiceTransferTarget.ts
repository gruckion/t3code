// Only a direct request in the current spoken turn may start another device's microphone.
export function voiceTransferTarget(text: string): "mac" | "iphone" | undefined {
  const command = text
    .toLowerCase()
    .replace(/[,.!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match =
    /^(?:please )?(?:(?:can|could|would|will) you )?(?:please )?(?:(?:transfer|move|switch|send|hand off) (?:this|the|my) (?:live voice |voice )?(?:call|conversation|chat)|(?:transfer|switch)(?: me)?) (?:over )?to (?:my |the )?(mac(?:book(?: pro| air)?)?|desktop|iphone|phone)(?: please)?$/.exec(
      command,
    );
  if (!match) return undefined;
  return match[1]?.endsWith("phone") ? "iphone" : "mac";
}
