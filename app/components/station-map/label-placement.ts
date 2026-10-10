export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StationLabelCandidate {
  id: string;
  label: ScreenRect;
  position: ScreenRect;
  priority: number;
}

export const LABEL_FADE_OUT_ZOOM = 3.75;
export const LABEL_MIN_SIZE_ZOOM = 4.5;
export const LABEL_FULL_SIZE_ZOOM = 7;
export const MIN_LABEL_SCALE = 0.7;
const MAX_LABEL_OVERLAP = 0.12;

function smoothstep(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** Shrink to a readable minimum, then fade out while keeping station dots visible. */
export function labelAppearance(zoom: number) {
  const growth = smoothstep(
    (zoom - LABEL_MIN_SIZE_ZOOM) / (LABEL_FULL_SIZE_ZOOM - LABEL_MIN_SIZE_ZOOM)
  );
  return {
    scale: MIN_LABEL_SCALE + (1 - MIN_LABEL_SCALE) * growth,
    opacity: smoothstep((zoom - LABEL_FADE_OUT_ZOOM) / (LABEL_MIN_SIZE_ZOOM - LABEL_FADE_OUT_ZOOM)),
  };
}

function overlaps(a: ScreenRect, b: ScreenRect, clearance: number) {
  return (
    a.left < b.right + clearance &&
    a.right + clearance > b.left &&
    a.top < b.bottom + clearance &&
    a.bottom + clearance > b.top
  );
}

function crowded(a: ScreenRect, b: ScreenRect) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const smallerArea = Math.min(
    (a.right - a.left) * (a.bottom - a.top),
    (b.right - b.left) * (b.bottom - b.top)
  );
  return width * height > smallerArea * MAX_LABEL_OVERLAP;
}

/** Reveal labels as space allows, keeping the selected station first. */
export function visibleStationLabels(
  candidates: StationLabelCandidate[],
  {
    zoom,
    viewport,
    selectedId,
    obstacles = [],
  }: {
    zoom: number;
    viewport: ScreenRect;
    selectedId: string | null;
    obstacles?: ScreenRect[];
  }
): Set<string> {
  const visible = new Set<string>();
  const occupied: ScreenRect[] = [];
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(b.id === selectedId) - Number(a.id === selectedId) ||
      a.priority - b.priority ||
      a.id.localeCompare(b.id)
  );

  for (const candidate of ordered) {
    if (!overlaps(viewport, candidate.position, 0) && !overlaps(viewport, candidate.label, 0))
      continue;
    const selected = candidate.id === selectedId;
    if (!selected) {
      if (labelAppearance(zoom).opacity === 0) continue;
      if (
        occupied.some((rect) => crowded(candidate.label, rect)) ||
        obstacles.some((rect) => overlaps(candidate.label, rect, 2)) ||
        candidates.some(
          (other) => other.id !== candidate.id && overlaps(candidate.label, other.position, 2)
        )
      ) {
        continue;
      }
    }
    visible.add(candidate.id);
    occupied.push(candidate.label);
  }

  return visible;
}
