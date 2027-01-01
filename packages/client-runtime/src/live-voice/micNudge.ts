import motion from "./micNudge.json" with { type: "json" };

// Apply the Lottie null layer to the platform's existing mic glyph.
export const micNudge = {
  duration: (motion.op * 1000) / motion.fr,
  frames: motion.layers[0]!.ks.r.k.map(({ t, s }) => ({
    offset: t / motion.op,
    rotation: (s[0] ?? 0) + "deg",
  })),
};
