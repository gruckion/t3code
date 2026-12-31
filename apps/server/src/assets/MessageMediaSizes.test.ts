import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import { snapshotViewedImage, readViewedImageSize } from "./MessageMediaSizes.ts";

const PNG_3X2 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);

it.layer(NodeServices.layer)("readViewedImageSize", (it) => {
  it.effect(
    "keeps a viewed screenshot when the original is removed, without copying arbitrary files",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "viewed-image-" });
        const original = path.join(root, "voice-panel-check.png");
        const capture = (file: string) =>
          snapshotViewedImage(file, root, "thread-1", "item-1", false);
        yield* fs.writeFile(original, PNG_3X2);
        const result = yield* capture(original);
        yield* fs.remove(original);
        assert.isDefined(result);
        assert.deepEqual(yield* readViewedImageSize(result!.viewedImagePath, root), {
          width: 3,
          height: 2,
        });
        yield* fs.writeFileString(original, "this is not an image");
        assert.isUndefined(yield* capture(original));
        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "outside-" });
        yield* fs.writeFile(path.join(outside, "private.png"), PNG_3X2);
        assert.isUndefined(yield* capture(path.join(outside, "private.png")));
      }).pipe(Effect.provide(ServerConfig.layerTest(process.cwd(), { prefix: "viewed-state-" }))),
  );
  it.effect("reads the image a tool opened, but never touches a network path", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "viewed-image-" });
      yield* fileSystem.writeFile(path.join(root, "shot 100%25#1.png"), PNG_3X2);
      const opened: string[] = [];
      const read = (viewedPath: string) =>
        readViewedImageSize(viewedPath, root).pipe(
          Effect.provideService(FileSystem.FileSystem, {
            ...fileSystem,
            realPath: (file) => {
              opened.push(file);
              return fileSystem.realPath(file);
            },
          }),
        );

      assert.deepEqual(yield* read("shot 100%25#1.png"), { width: 3, height: 2 });
      assert.lengthOf(opened, 1);

      // Windows signs in to a share's host as soon as anything opens the path.
      for (const share of [
        "\\\\host\\share\\x.png",
        "//host/share/x.png",
        "file://host/share/x.png",
      ]) {
        assert.isNull(yield* read(share));
      }
      assert.lengthOf(opened, 1);
    }),
  );
});
