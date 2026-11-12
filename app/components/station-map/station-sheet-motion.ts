export type SheetPosition = "full" | "half" | "closed";
export type SheetStop = { position: SheetPosition; top: number };

const PROJECTION_MS = 155;

export function projectedSheetStop(
  stops: readonly SheetStop[],
  top: number,
  velocity: number
): SheetStop {
  const nearest = stops.reduce((best, stop) =>
    Math.abs(stop.top - top) < Math.abs(best.top - top) ? stop : best
  );
  if (velocity === 0) return nearest;

  const direction = Math.sign(velocity);
  const orderedStops = direction > 0 ? stops : [...stops].reverse();
  const next = orderedStops.find((stop) => (stop.top - nearest.top) * direction > 0);
  if (!next) return nearest;

  const gap = Math.abs(next.top - nearest.top);
  // Momentum helps cross a midpoint, but a flick that has just reached a stop
  // still lands there. Skipping a stop takes a longer drag.
  const projectedTravel = (top - nearest.top) * direction;
  const momentum = Math.min(Math.abs(velocity) * PROJECTION_MS, gap * 0.45);
  return projectedTravel + momentum >= gap / 2 ? next : nearest;
}

export function sheetSnapMotion(position: SheetPosition, distance: number, velocity: number) {
  const closing = position === "closed";
  const speed = Math.sign(distance) * velocity;
  const remaining = Math.abs(distance);
  const durationEstimate = closing
    ? 145 + remaining * 0.36 - Math.max(0, speed) * 46
    : 145 + remaining * 0.55 - Math.max(0, speed) * 37;
  const duration = Math.round(
    Math.max(closing ? 130 : 145, Math.min(closing ? 220 : 360, durationEstimate))
  );
  const slope = Math.max(closing ? -0.6 : 0, (speed * duration) / Math.max(1, remaining));
  // WebKit can run cubic-bezier transform transitions on the compositor.
  // The first control point carries release velocity into the transition.
  const startX = closing ? 0.33 : 0.28;
  const startY = Math.min(0.9, startX * slope);
  const endX = closing ? 0.6 : 0.53;

  return {
    duration,
    easing: `cubic-bezier(${startX}, ${startY.toFixed(3)}, ${endX.toFixed(3)}, 1)`,
  };
}
