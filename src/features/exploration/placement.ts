import type { Rect } from './types.ts';

function rectsOverlap(a: Rect, b: Rect, padding = 28): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

/**
 * 为待创建的 N 个副本计算完全不与现有顶层画板重叠的坐标（支持不同尺寸画框）
 */
export function computeCollisionFreePositions(
  sourceBounds: Rect,
  existingBounds: Rect[],
  count = 2,
  targetSizes?: Array<{ width: number; height: number }>
): Array<{ x: number; y: number }> {
  const gap = Math.max(64, Math.round(sourceBounds.width * 0.14));
  // Keep siblings together, reserve vertical room for their toolbars.
  if (count === 2) {
    const a = targetSizes?.[0] ?? sourceBounds,
      b = targetSizes?.[1] ?? sourceBounds;
    const h = a.height + b.height + 110;
    const top = sourceBounds.y + (sourceBounds.height - h) / 2;
    const slot = {
      x: sourceBounds.x + sourceBounds.width + 150,
      y: top,
      width: Math.max(a.width, b.width),
      height: h,
    };
    for (const other of [...existingBounds].sort((l, r) => l.x - r.x)) {
      if (rectsOverlap(slot, other, 80)) slot.x = other.x + other.width + 150;
    }
    return [
      { x: slot.x, y: top },
      { x: slot.x, y: top + a.height + 110 },
    ];
  }
  const occupied: Rect[] = [...existingBounds];
  const results: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i++) {
    const w = targetSizes?.[i]?.width ?? sourceBounds.width;
    const h = targetSizes?.[i]?.height ?? sourceBounds.height;
    let placed: Rect | null = null;

    for (let row = 0; row < 5 && !placed; row++) {
      const y = sourceBounds.y + row * (Math.max(sourceBounds.height, h) + gap + 36);
      const startX = row === 0 ? sourceBounds.x + sourceBounds.width + gap : sourceBounds.x;

      for (let col = 0; col < 14; col++) {
        const x = startX + col * (Math.max(sourceBounds.width, w) + gap);
        const candidate: Rect = { x, y, width: w, height: h };
        const hasConflict = occupied.some((box) => rectsOverlap(candidate, box, 28));
        if (!hasConflict) {
          placed = candidate;
          break;
        }
      }
    }

    if (!placed) {
      const maxRight = occupied.reduce(
        (max, b) => Math.max(max, b.x + b.width),
        sourceBounds.x + sourceBounds.width
      );
      placed = { x: maxRight + gap, y: sourceBounds.y, width: w, height: h };
    }

    occupied.push(placed);
    results.push({ x: placed.x, y: placed.y });
  }

  return results;
}
