"use strict";

const path = require("path");
const fs = require("fs");
const { IOSConfig, withDangerousMod } = require("expo/config-plugins");

const IMAGE_NAME = "mine.message.brain";

// Lucide's message-circle and brain, matching MessageBrainIcon on web. Inline so that the native
// fingerprint, which hashes this file but not the files it reads, changes with the drawing.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/>
<g transform="translate(4.8 4.8) scale(.6)" stroke-width="2.33">
<path d="M12 18V5"/>
<path d="M17.598 6.5A3 3 0 1 0 12 5a3 3 0 1 0-5.598 1.5"/>
<path d="M17.997 5.125a4 4 0 0 1 2.526 5.77"/>
<path d="M18 18a4 4 0 0 0 2-7.464"/>
<path d="M19.967 17.483A4 4 0 1 1 12 18a4 4 0 1 1-7.967-.517"/>
<path d="M6 18a4 4 0 0 1-2-7.464"/>
<path d="M6.003 5.125a4 4 0 0 0-2.526 5.77"/>
</g>
</svg>
`;

const CONTENTS =
  JSON.stringify(
    {
      images: [{ idiom: "universal", filename: `${IMAGE_NAME}.svg` }],
      info: { author: "expo", version: 1 },
      properties: {
        "preserves-vector-representation": true,
        "template-rendering-intent": "template",
      },
    },
    null,
    2,
  ) + "\n";

module.exports = function withMineShowWorkIcon(config) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const imageSet = path.join(
        IOSConfig.Paths.getSourceRoot(cfg.modRequest.projectRoot),
        "Images.xcassets",
        `${IMAGE_NAME}.imageset`,
      );
      fs.mkdirSync(imageSet, { recursive: true });
      fs.writeFileSync(path.join(imageSet, "Contents.json"), CONTENTS);
      fs.writeFileSync(path.join(imageSet, `${IMAGE_NAME}.svg`), SVG);
      return cfg;
    },
  ]);
};
