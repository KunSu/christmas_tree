/** Photos in hanging order: position 1 first (top of the tree). */
export function inHangingOrder<T extends { position: number }>(photos: readonly T[]): T[] {
  return [...photos].sort((a, b) => a.position - b.position);
}
