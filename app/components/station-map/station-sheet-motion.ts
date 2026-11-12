export type SheetPosition = "full" | "half" | "closed";
export type SheetStop = { position: SheetPosition; top: number };

const PROJECTION_MS = 155;
const SPRING_RESPONSE_MS = 350;
const MAX_TOP_OVERDRAG = 24;
const OVERDRAG_EXPONENT = 0.6;

export function draggedSheetTop(fromTop: number, travel: number, minTop: number, maxTop: number) {
  // Undo the resistance if the user catches the sheet during a rebound.
  const overdrag = minTop - fromTop;
  const start = overdrag > 1 ? minTop - overdrag ** (1 / OVERDRAG_EXPONENT) : fromTop;
  const top = start + travel;
  if (top >= minTop) return Math.min(top, maxTop);

  const excess = minTop - top;
  return minTop - Math.min(excess, excess ** OVERDRAG_EXPONENT, MAX_TOP_OVERDRAG);
}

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

export function sheetSpringMotion(
  stop: SheetStop,
  fromTop: number,
  velocity: number,
  minTop: number,
  maxTop: number
) {
  const displacement = fromTop - stop.top;
  const closing = stop.position === "closed";
  const angularFrequency = closing ? 0.034 : (2 * Math.PI) / SPRING_RESPONSE_MS;
  const dampingRatio = velocity === 0 ? 1 : closing ? 0.9 : 0.85;
  const decay = angularFrequency * dampingRatio;
  const oscillation = angularFrequency * Math.sqrt(1 - dampingRatio ** 2);
  // Solve the damped spring with the release position and velocity as initial conditions.
  const slope = velocity + decay * displacement;
  const sineWeight = oscillation ? slope / oscillation : 0;
  const amplitude = Math.hypot(displacement, sineWeight);
  const settleDistance = 0.25;
  if (amplitude <= settleDistance) return null;

  const reboundStart = Math.min(fromTop, minTop);
  const reboundRoom = Math.max(0, reboundStart - (minTop - MAX_TOP_OVERDRAG));
  const samples = [{ time: 0, top: fromTop }];
  // Take the first sample close to release to preserve its velocity on the first segment.
  let time = 1;
  for (; ; time += 8) {
    const scale = Math.exp(-decay * time);
    const envelope = oscillation ? amplitude : amplitude + Math.abs(slope) * time;
    if (scale * envelope <= settleDistance) break;

    const angle = oscillation * time;
    const remaining = oscillation
      ? displacement * Math.cos(angle) + sineWeight * Math.sin(angle)
      : displacement + slope * time;
    const top = stop.top + scale * remaining;
    if (closing && top >= maxTop) break;

    // Ease into the top limit so fast flicks still turn around without a hard stop.
    const excess = reboundStart - top;
    const resistedTop =
      excess > 0 ? reboundStart - (reboundRoom * excess) / (reboundRoom + excess) : top;
    samples.push({ time, top: Math.min(resistedTop, maxTop) });
  }
  if (samples.length === 1 && fromTop === stop.top) return null;
  samples.push({ time, top: stop.top });
  return { duration: time, samples };
}

export function sheetSnapMotion(position: SheetPosition, distance: number) {
  const closing = position === "closed";
  const remaining = Math.abs(distance);
  const durationEstimate = 145 + remaining * (closing ? 0.36 : 0.55);
  const duration = Math.round(
    Math.max(closing ? 130 : 145, Math.min(closing ? 220 : 360, durationEstimate))
  );
  return {
    duration,
    easing: closing ? "cubic-bezier(0.33, 0, 0.6, 1)" : "cubic-bezier(0.28, 0, 0.53, 1)",
  };
}
