export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StationLabelCandidate {
  id: string;
  label: ScreenRect;
  dot: ScreenRect;
}

export const LABEL_MIN_SIZE_ZOOM = 4.5;
export const LABEL_FULL_SIZE_ZOOM = 7;
export const MIN_LABEL_SCALE = 0.7;

function smoothstep(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** Scale readings smoothly while leaving layout choice to the space available. */
export function labelAppearance(zoom: number) {
  const growth = smoothstep(
    (zoom - LABEL_MIN_SIZE_ZOOM) / (LABEL_FULL_SIZE_ZOOM - LABEL_MIN_SIZE_ZOOM)
  );
  return {
    scale: MIN_LABEL_SCALE + (1 - MIN_LABEL_SCALE) * growth,
  };
}

function overlaps(a: ScreenRect, b: ScreenRect) {
  return (
    Math.max(a.left, b.left) < Math.min(a.right, b.right) &&
    Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom)
  );
}

/**
 * First rule out pills that cover a neighboring dot. Check the remaining
 * full pills against one another.
 * Include offscreen stations so panning never resets their chip/dot presentation.
 */
export function visibleStationLabels(
  candidates: readonly StationLabelCandidate[],
  {
    previousVisible,
    zoomDirection,
  }: { previousVisible?: ReadonlySet<string>; zoomDirection?: "in" | "out" } = {}
): Set<string> {
  // As zoom increases, the distance between stations grows. Keep any pills
  // that already fit and use their bounds when considering new ones.
  const keepOpen = (id: string) => zoomDirection === "in" && previousVisible?.has(id);
  const eligible = candidates.filter(({ id, label }) => {
    if (keepOpen(id)) return true;
    if (zoomDirection === "out" && previousVisible && !previousVisible.has(id)) return false;
    return !candidates.some((other) => other.id !== id && overlaps(label, other.dot));
  });
  const visible = new Set<string>();
  for (const { id, label } of eligible) {
    if (
      keepOpen(id) ||
      !eligible.some((other) => other.id !== id && overlaps(label, other.label))
    ) {
      visible.add(id);
    }
  }
  return visible;
}
