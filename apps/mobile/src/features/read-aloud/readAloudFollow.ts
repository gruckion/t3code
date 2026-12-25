/** After the user scrolls, following waits this long and for the reading position to be in view. */
const FOLLOW_PAUSE_MS = 3_000;
/** The word stays in the middle 60% of the feed; leaving it scrolls it to 40%. As on the web. */
const FOLLOW_BAND_TOP = 0.2;
const FOLLOW_BAND_BOTTOM = 0.8;
const FOLLOW_TARGET = 0.4;

/** A thread feed that can scroll the reading position into view. */
export interface ReadAloudFeed {
  readonly threadKey: string;
  /** The feed's visible area, in window coordinates. */
  readonly measure: (callback: (top: number, height: number) => void) => void;
  readonly scrollBy: (delta: number) => void;
}

/** A highlighted line, in window coordinates. */
export interface ReadAloudFollowTarget {
  readonly top: number;
  readonly height: number;
  /** A block's first line, shown while no word can be highlighted. */
  readonly blockOnly: boolean;
  /** The block differs from the one followed last. */
  readonly newBlock: boolean;
}

const feeds = new Set<ReadAloudFeed>();
let userScrolledAt: number | null = null;
let followRequested = false;

export function registerReadAloudFeed(feed: ReadAloudFeed): () => void {
  feeds.add(feed);
  return () => {
    feeds.delete(feed);
  };
}

/** The user dragged the feed; following pauses so it does not pull them back. */
export function markReadAloudUserScroll(): void {
  userScrolledAt = Date.now();
}

/** Scrolls to the reading position again, after the user asked for it by starting or jumping. */
export function requestReadAloudFollow(): void {
  userScrolledAt = null;
  followRequested = true;
}

export function followReadAloud(threadKey: string, target: ReadAloudFollowTarget): void {
  // Only on a new block: a word missing inside a tall block must not scroll back to its top.
  if (target.blockOnly && !target.newBlock && !followRequested) return;
  const feed = [...feeds].find((candidate) => candidate.threadKey === threadKey);
  if (feed === undefined) return;
  feed.measure((top, height) => {
    const bottom = target.top + target.height;
    if (userScrolledAt !== null && !followRequested) {
      if (Date.now() - userScrolledAt < FOLLOW_PAUSE_MS) return;
      // Follow again once the user scrolls the reading position into view.
      if (bottom < top || target.top > top + height) return;
      userScrolledAt = null;
    }
    followRequested = false;
    if (target.top >= top + height * FOLLOW_BAND_TOP && bottom <= top + height * FOLLOW_BAND_BOTTOM) {
      return;
    }
    feed.scrollBy(target.top - (top + height * FOLLOW_TARGET));
  });
}
