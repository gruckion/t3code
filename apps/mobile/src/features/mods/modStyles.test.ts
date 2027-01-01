import * as NodeZlib from "node:zlib";

import { describe, expect, it } from "vite-plus/test";

import { readDefaultMobileThemeVariables } from "../../lib/mobileTheme.test-support";
import { rgbaPngDataUrl } from "./modImage";
import { boxStyle, colorOf, MOD_CELL, MOD_LINE, modTokensOf } from "./modStyles";

const FONTS = { regular: "System", medium: "System", semibold: "System", bold: "System" };
const light = modTokensOf(readDefaultMobileThemeVariables("light"), false, FONTS, "Menlo");
const dark = modTokensOf(readDefaultMobileThemeVariables("dark"), true, FONTS, "Menlo");

describe("mod styles", () => {
  it("measures a Box the way Desktop's engine does", () => {
    expect(
      boxStyle(
        { width: 10, height: 2, padding: "md", gap: 1, marginTop: 2, flexDirection: "column" },
        light,
        MOD_CELL,
      ),
    ).toMatchObject({
      flexDirection: "column",
      width: 10 * MOD_CELL,
      height: 2 * MOD_LINE,
      paddingTop: 12,
      paddingLeft: 12,
      marginTop: MOD_LINE,
    });
    // A bordered Box gets Desktop's card padding unless the mod sets its own.
    expect(boxStyle({ borderStyle: "round" }, light, MOD_CELL)).toMatchObject({
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderWidth: 1,
    });
  });

  it("resolves colours through theme keys, then literal values, in either appearance", () => {
    expect(colorOf("success", light)).toBe("#006c10");
    expect(colorOf("success", dark)).toBe("#53c556");
    expect(colorOf("#12ab34", light)).toBe("#12ab34");
    expect(colorOf("rgb(1, 2, 3)", light)).toBe("rgb(1, 2, 3)");
    expect(colorOf("url(javascript:alert(1))", light)).toBeNull();
  });
});

describe("rgbaPngDataUrl", () => {
  it("wraps raw RGBA pixels in a PNG that decodes back to them", () => {
    const pixels = Buffer.from([255, 0, 0, 255, 0, 0, 255, 128]);
    const url = rgbaPngDataUrl(pixels.toString("base64"), 2, 1);
    expect(url).not.toBeNull();
    const png = Buffer.from(String(url).replace("data:image/png;base64,", ""), "base64");
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    const idat = png.indexOf("IDAT");
    const length = png.readUInt32BE(idat - 4);
    const scanline = NodeZlib.inflateSync(png.subarray(idat + 4, idat + 4 + length));
    // One filter byte (none), then the row as given.
    expect([...scanline]).toEqual([0, ...pixels]);
  });

  it("refuses bytes that are not width * height pixels", () => {
    expect(rgbaPngDataUrl(Buffer.from([1, 2, 3]).toString("base64"), 1, 1)).toBeNull();
  });
});
