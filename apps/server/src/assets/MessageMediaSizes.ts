import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts/chatAttachment";
import type { OrchestrationV2MessageMediaSizes } from "@t3tools/contracts/orchestrationV2";
import {
  classifyMarkdownImageSource,
  markdownImageSizeKey,
  viewedImageMarkdownSource,
} from "@t3tools/shared/markdownLinks";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { readImageDimensions } from "@t3tools/shared/imageDimensions";
import { createDeterministicAttachmentId } from "../attachmentStore.ts";
import { ServerConfig } from "../config.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import { makeIsServerInternalPath } from "../auth/serverInternalPaths.ts";
import { toHostDrivePath } from "../workspace/hostDrivePath.ts";
import {
  openMediaFile,
  readMediaFileBytes,
  HEADER_IMAGE_EXTENSIONS,
  readImageDimensionsFromHeader,
} from "./MediaFile.ts";

// Later images in a reply that embeds more size themselves as their asset URLs arrive.
const MESSAGE_MEDIA_SIZES_MAX = 32;

/** The pixel size of a host image, or null when it is missing or its header gives none. */
const readHostImageSize = Effect.fn("MessageMediaSizes.readHostImageSize")(function* (
  filePath: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  // The reader refuses non-canonical paths (`./`, symlinks); asset URLs resolve them first too.
  return yield* toHostDrivePath(filePath).pipe(
    Effect.flatMap((hostPath) => fileSystem.realPath(hostPath)),
    Effect.flatMap(readImageDimensionsFromHeader),
    Effect.orElseSucceed(() => null),
  );
});

// A tool's source path may disappear in the very next command. Keep the original path in
// the tool input and serve the captured frame through the same protected media-file route.
export const snapshotViewedImage = Effect.fn("MessageMediaSizes.snapshotViewedImage")(
  function* (
    viewedPath: string,
    workspaceRoot: string,
    threadId: string,
    itemId: string,
    fullAccess: boolean,
  ) {
    const source = classifyMarkdownImageSource(
      viewedImageMarkdownSource(viewedPath),
      workspaceRoot,
    );
    if (source._tag !== "WorkspaceFile") return;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* ServerConfig;
    const canonical = yield* fs.realPath(yield* toHostDrivePath(source.path));
    const extension = path.extname(canonical).toLowerCase();
    if (!HEADER_IMAGE_EXTENSIONS.has(extension)) return;
    if (!fullAccess && !isWithinRoot(path, canonical, yield* fs.realPath(workspaceRoot))) return;
    const isServerInternalPath = yield* makeIsServerInternalPath;
    if (yield* isServerInternalPath(canonical)) return;
    const file = yield* openMediaFile(canonical);
    if (
      !file ||
      file.info.size <= 0n ||
      file.info.size > BigInt(PROVIDER_SEND_TURN_MAX_IMAGE_BYTES)
    )
      return;
    const bytes = yield* readMediaFileBytes(canonical, file, Number(file.info.size));
    if (bytes.length !== Number(file.info.size)) return;
    const viewedImageDimensions = readImageDimensions(bytes);
    const id = createDeterministicAttachmentId(threadId, "viewed-image:" + itemId);
    if (!viewedImageDimensions || !id) return;
    const viewedImagePath = path.join(config.attachmentsDir, id + extension);
    yield* fs.makeDirectory(config.attachmentsDir, { recursive: true });
    yield* fs.writeFile(viewedImagePath, bytes, { flag: "wx", mode: 0o600 }).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "AlreadyExists",
        () => Effect.void,
      ),
    );
    return { viewedImagePath, viewedImageDimensions };
  },
  Effect.scoped,
  Effect.orElseSucceed(() => undefined),
);

/** The pixel size of the image a tool opened, from the path the tool reported. */
export const readViewedImageSize = Effect.fn("MessageMediaSizes.readViewedImageSize")(function* (
  viewedPath: string,
  workspaceRoot: string,
) {
  // The clients' own rule. It refuses network paths, which Windows would sign in to.
  const source = classifyMarkdownImageSource(viewedImageMarkdownSource(viewedPath), workspaceRoot);
  return source._tag === "WorkspaceFile" ? yield* readHostImageSize(source.path) : null;
});

/**
 * Reads the pixel sizes of the local images a finished message embeds, resolving relative paths
 * the way clients do. Missing or unreadable files are left out.
 */
export const readMessageMediaSizes = Effect.fn("MessageMediaSizes.read")(function* (
  markdown: string,
  workspaceRoot: string,
) {
  const path = yield* Path.Path;
  // Most replies embed no image; only those pay for the chat pipeline's parse.
  if (!/!\[|<img\b/i.test(markdown)) return undefined;
  const { chatMarkdownImageSources } = yield* Effect.promise(
    () => import("@t3tools/shared/markdownPipeline"),
  );
  // The renderer's own parse, so escapes, character references and theme variants key as clients see them.
  const files = [...new Set(chatMarkdownImageSources(markdown))]
    .flatMap((destination) => {
      const source = classifyMarkdownImageSource(destination, workspaceRoot);
      return source._tag === "WorkspaceFile" &&
        HEADER_IMAGE_EXTENSIONS.has(path.extname(source.path).toLowerCase())
        ? [{ key: markdownImageSizeKey(destination), path: source.path }]
        : [];
    })
    .slice(0, MESSAGE_MEDIA_SIZES_MAX);
  if (files.length === 0) return undefined;
  const read = yield* Effect.forEach(
    files,
    (file) =>
      readHostImageSize(file.path).pipe(
        Effect.map((size) => (size === null ? [] : [[file.key, size] as const])),
      ),
    { concurrency: 4 },
  );
  const entries = read.flat();
  const sizes: OrchestrationV2MessageMediaSizes | undefined =
    entries.length === 0 ? undefined : Object.fromEntries(entries);
  return sizes;
});
