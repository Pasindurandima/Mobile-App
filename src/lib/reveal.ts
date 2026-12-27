/**
 * How far to scroll down so that a block (top..bottom) is inside the visible area (visTop..visBottom).
 * Scrolls only as much as needed, and never pushes the top of the block out of view. All values are screen pixels.
 */
export function revealDelta(top: number, bottom: number, visTop: number, visBottom: number, gap = 8): number {
  const hidden = bottom + gap - visBottom;
  if (hidden <= 0) return 0;
  return Math.max(0, Math.min(hidden, top - gap - visTop));
}
