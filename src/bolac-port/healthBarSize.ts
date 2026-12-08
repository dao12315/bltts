/** Native health indicator uses zero to seven filled segments. */
export function clampHealthSegments(segments: number): number {
  return Math.max(0, Math.min(7, segments));
}
