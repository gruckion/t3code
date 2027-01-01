import { expect, it } from "vite-plus/test";

import { fileReadAloudId } from "@t3tools/client-runtime/read-aloud";
import { readAloudHighlightRoot, readAloudSourceAt } from "./readAloudHighlight";

/** Renders `html` as the rendered text of read-aloud `id`, until disposed. */
function mountReadAloudRoot(id: string, html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  const release = readAloudHighlightRoot(id)(root);
  return {
    root,
    [Symbol.dispose]: () => {
      release?.();
      root.remove();
    },
  };
}

it("reads from a clicked block at its place in the file, not in its rendered piece", () => {
  const id = fileReadAloudId("env", "/repo", "notes.md");
  const markdown = "# Meeting notes\n\n- first item\n\n- second item\n\n- ![chart](chart.png)\n";
  const chart = markdown.indexOf("- ![chart]");
  // The second piece of the file starts at offset 17; its item starts at 0 in that piece.
  using mounted = mountReadAloudRoot(
    id,
    `
    <div data-speech-base="0"><h1>Meeting notes</h1></div>
    <div data-speech-base="17"><ul><li data-speech-start="0" data-speech-end="12">first item</li></ul></div>
    <div data-speech-base="none"><ol><li data-speech-start="0" data-speech-end="13">second item</li></ol></div>
    <div data-speech-base="${chart}"><ul><li data-speech-start="0" data-speech-end="21"><img alt=""></li></ul></div>`,
  );

  const [first, second, image] = mounted.root.querySelectorAll("li");
  expect(first && readAloudSourceAt(id, markdown, first, 0)).toBe(markdown.indexOf("first"));
  // A piece with no known offset is matched by its words instead.
  expect(second && readAloudSourceAt(id, markdown, second, 0)).toBe(markdown.indexOf("second"));
  // A block that shows no words is read from its start in the file.
  expect(image && readAloudSourceAt(id, markdown, image, 0)).toBe(chart);
});
