interface HastPosition {
  readonly start: { readonly offset?: number | undefined };
  readonly end: { readonly offset?: number | undefined };
}

type HastNode = {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  position?: HastPosition | undefined;
  children?: HastNode[];
};

/** Markdown offsets of a rendered block, for read aloud to find the words it speaks. */
export interface SpeechOffsetProps {
  readonly "data-speech-start"?: number;
  readonly "data-speech-end"?: number;
}

// Not `tr`: a table is one speech block, and its header row would shadow it.
const SPEECH_BLOCK_TAGS = new Set([
  "p",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "blockquote",
]);

/**
 * Tags block elements with their markdown offsets. Renderers that replace their element (code,
 * alerts, details) pass `speechOffsetProps(node)` to their own wrapper instead.
 */
export function rehypeSpeechOffsets() {
  return (tree: HastNode) => {
    const visit = (node: HastNode) => {
      if (node.type === "element" && node.tagName && SPEECH_BLOCK_TAGS.has(node.tagName)) {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) {
          node.properties = { ...node.properties, dataSpeechStart: start, dataSpeechEnd: end };
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

export function speechOffsetProps(
  node: { readonly position?: HastPosition | undefined } | undefined,
): SpeechOffsetProps {
  const start = node?.position?.start.offset;
  const end = node?.position?.end.offset;
  return start === undefined || end === undefined
    ? {}
    : { "data-speech-start": start, "data-speech-end": end };
}
