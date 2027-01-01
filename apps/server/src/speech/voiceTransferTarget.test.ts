import { expect, it } from "vite-plus/test";

import { voiceTransferTarget } from "./voiceTransferTarget.ts";

it.each([
  // Said on a live call on 1 January 2027, when nothing transferred.
  ["There we go. Right, can you transfer this call to the desktop, please Are you doing it", "mac"],
  ["Okay, so, um, move this call over to my iPhone now. Thank you!", "iphone"],
  ["Please can you switch me to my phone?", "iphone"],
  ["Transfer this call to my MacBook Pro.", "mac"],
])("transfers on a direct request with conversational framing: %s", (text, target) => {
  expect(voiceTransferTarget(text)).toBe(target);
});

it.each([
  "Right, don't transfer this call to the desktop.",
  "Okay, if I asked you to transfer this call to the desktop, would it work?",
  "Right, what happens when you transfer this call to the desktop?",
  "Okay, he said, transfer this call to the desktop.",
  'Right, "transfer this call to the desktop."',
  "Right, I asked can you transfer this call to the desktop, please. Are you doing it?",
  "Can you transfer this call to the desktop? Is that possible?",
  "Can you transfer this call to the desktop, please. Actually, never mind.",
  "Transfer this call to the desktop. No, wait.",
  "Transfer this call to the desktop, not now.",
  "Transfer this call to the desktop later.",
  "Transfer this call to the desktop when the build is done.",
  "And then transfer this call to the desktop.",
  "You transfer this call to the desktop, right?",
  "Okay, transfer this call to the desktop team.",
  "Right, transfer this call to the iPad.",
  "Transfer this call to the desktop. Transfer this call to my iPhone.",
  "Right, send this file to the desktop, please.",
  "There we go. Are you doing it?",
])("does not transfer without one direct, current request: %s", (text) => {
  expect(voiceTransferTarget(text)).toBeUndefined();
});
