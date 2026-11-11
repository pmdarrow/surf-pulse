import type { ScreenRect } from "./label-placement";

/** Find the shortest screen translation that clears the details and stays on the map. */
export function minimumStationPan(
  station: ScreenRect,
  details: ScreenRect,
  viewport: ScreenRect,
  gap = 8
): [number, number] {
  const minX = viewport.left + gap - station.left;
  const maxX = viewport.right - gap - station.right;
  const minY = viewport.top + gap - station.top;
  const maxY = viewport.bottom - gap - station.bottom;
  if (minX > maxX || minY > maxY) return [0, 0];
  const x = Math.max(minX, Math.min(0, maxX));
  const y = Math.max(minY, Math.min(0, maxY));
  // Start with the minimum pan into the viewport, then check whether that
  // position also clears the popover.
  if (
    station.right + x <= details.left - gap ||
    station.left + x >= details.right + gap ||
    station.bottom + y <= details.top - gap ||
    station.top + y >= details.bottom + gap
  )
    return [x, y];

  // A clear rectangle must be above, below, left, or right of the popover.
  // Each candidate moves only far enough to reach that edge and fit the viewport.
  const candidates: [number, number][] = [
    [x, Math.min(y, details.top - gap - station.bottom)],
    [Math.max(x, details.right + gap - station.left), y],
    [Math.min(x, details.left - gap - station.right), y],
    [x, Math.max(y, details.bottom + gap - station.top)],
  ];
  let closest: [number, number] = [0, 0];
  let distance = Infinity;
  for (const [dx, dy] of candidates) {
    if (dx < minX || dx > maxX || dy < minY || dy > maxY) continue;
    const nextDistance = Math.hypot(dx, dy);
    if (nextDistance < distance) {
      closest = [dx, dy];
      distance = nextDistance;
    }
  }
  return closest;
}
