import { expect, it } from "vite-plus/test";

import { fileReadAloudId, isFileReadAloudId } from "./readAloudFile";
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
  const markdown = "# Notes\n\n- first item\n\n- second item\n";
  // The second piece of the file starts at offset 9; its item starts at 0 in that piece.
  using mounted = mountReadAloudRoot(
    id,
    `
    <div data-speech-base="0"><h1>Notes</h1></div>
    <div data-speech-base="9"><ul><li data-speech-start="0" data-speech-end="12">first item</li></ul></div>
    <div data-speech-base="none"><ol><li data-speech-start="0" data-speech-end="13">second item</li></ol></div>`,
  );

  const [first, second] = mounted.root.querySelectorAll("li");
  expect(first && readAloudSourceAt(id, markdown, first, 0)).toBe(9);
  // A piece with no known offset is matched by its words instead.
  expect(second && readAloudSourceAt(id, markdown, second, 0)).toBe(markdown.indexOf("second"));
});

it("keeps file ids apart from reply ids", () => {
  expect(isFileReadAloudId(fileReadAloudId("env", "/repo", "a.md"))).toBe(true);
  expect(isFileReadAloudId("env:thread:message")).toBe(false);
});
