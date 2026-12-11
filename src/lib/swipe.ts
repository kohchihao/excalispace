/**
 * Turns a stream of wheel events into "swipe left/right" decisions, for a
 * two-finger horizontal swipe on a trackpad. One gesture gives at most one
 * swipe: after it fires, it waits for the wheel to go quiet before it can
 * fire again, so momentum scrolling doesn't skip through several spaces.
 */
export interface SwipeOptions {
  /** Horizontal distance (px of wheel delta) that counts as a swipe. */
  threshold?: number;
  /** A pause this long (ms) ends a gesture. */
  quietMs?: number;
}

/** Returns 1 for a swipe to the next item (fingers move left), -1 for previous, 0 otherwise. */
export function createSwipeTracker({ threshold = 80, quietMs = 220 }: SwipeOptions = {}) {
  let total = 0;
  let fired = false;
  let last = -Infinity;
  return (deltaX: number, deltaY: number, now: number): 1 | -1 | 0 => {
    if (now - last > quietMs) {
      total = 0;
      fired = false;
    }
    last = now;
    // Mostly vertical: that's scrolling the list, not a swipe.
    if (Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
    if (fired) return 0;
    total += deltaX;
    if (Math.abs(total) < threshold) return 0;
    fired = true;
    return total > 0 ? 1 : -1;
  };
}
