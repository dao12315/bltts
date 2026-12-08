import { clampHealthSegments } from './healthBarSize.ts';

/** Portable sizing values from ModScreen. The caller owns canvas and graphics state. */
export function screenGeometry(width: number, height: number) {
  const columns = Math.min(95, Math.max(11, Math.ceil(width / 22) + 2));
  const rows = Math.min(95, Math.max(4, Math.ceil((height - 32) / 16)));
  const viewHeight = rows * 16;
  const bufferWidth = (columns + 1) * 22;
  const bufferHeight = (rows + 3) * 16;
  return {
    columns, rows, viewHeight, bufferWidth, bufferHeight,
    menuOffsetX: Math.max(0, Math.trunc((width - 240) / 2)),
    menuOffsetY: Math.max(0, Math.trunc((height - 320) / 2)),
  };
}

/** Equivalent to TextLayout.clamp for the supplied logical screen width. */
export function clampTextX(x: number, textWidth: number, screenWidth: number): number {
  if (textWidth <= 0) return x;
  if (textWidth >= Math.max(232, screenWidth - 8) || x < 4) return 4;
  return Math.min(x, Math.max(236, screenWidth - 4) - textWidth);
}

export { clampHealthSegments };
