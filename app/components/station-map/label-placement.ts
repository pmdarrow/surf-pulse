import type { StationChipData } from "./types";

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StationLabelCandidate {
  id: string;
  kind: StationChipData["kind"];
  label: ScreenRect;
  /** The wider wind-and-wave layout, when the station has buoy wind readings. */
  fullLabel?: ScreenRect;
  position?: ScreenRect;
  priority: number;
}

export type StationLabelLayout = "compact" | "full";

export const LABEL_MIN_SIZE_ZOOM = 4.5;
export const LABEL_FULL_SIZE_ZOOM = 7;
export const MIN_LABEL_SCALE = 0.7;
const MAX_LABEL_OVERLAP = 0.12;
// Leave a buffer between adding and removing buoy wind near the fit boundary.
const EXPAND_LABEL_OVERLAP = 0.08;
const COLLAPSE_LABEL_OVERLAP = 0.16;

// Regional wind stations take precedence over nearby coastal/island stations.
const REGIONAL_WIND_STATIONS = [
  "environment_canada:CAHK", // Halifax
  "environment_canada:CYQY", // Sydney
  "environment_canada:CYQI", // Yarmouth
  "environment_canada:CWWE", // Western Head / Liverpool
  "environment_canada:CXLB", // Lunenburg
  "environment_canada:CESB", // Shelburne
  "environment_canada:CAUU", // Louisbourg
  "environment_canada:CXIB", // Ingonish
];

/** Buoys come first, followed by regional wind stations, then other wind stations. */
export function stationLabelPriority(station: Pick<StationChipData, "id" | "kind" | "stale">) {
  const freshness = station.stale ? 1 : 0;
  if (station.kind === "buoy") return freshness;
  const region = REGIONAL_WIND_STATIONS.indexOf(station.id);
  return 10 + (region < 0 ? REGIONAL_WIND_STATIONS.length : region) * 2 + freshness;
}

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

function area(rect: ScreenRect) {
  return (rect.right - rect.left) * (rect.bottom - rect.top);
}

function crowded(
  a: ScreenRect,
  b: ScreenRect,
  maxOverlap = MAX_LABEL_OVERLAP,
  referenceArea = Math.min(area(a), area(b))
) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height > referenceArea * maxOverlap;
}

/**
 * Keep established buoy detail ahead of land labels; add new wind halves where they fit.
 * Include offscreen stations so panning never resets their chip/dot presentation.
 * The map container clips the markers that are outside its viewport.
 */
export function stationLabelLayouts(
  candidates: StationLabelCandidate[],
  {
    selectedId,
    previousLayouts,
    zoomDirection = "none",
  }: {
    selectedId: string | null;
    previousLayouts?: ReadonlyMap<string, StationLabelLayout>;
    /** Reveal detail during zoom-in; only remove detail during zoom-out. */
    zoomDirection?: "in" | "out" | "none";
  }
): Map<string, StationLabelLayout> {
  const layouts = new Map<string, StationLabelLayout>();
  const occupied = new Map<string, ScreenRect>();
  const primaryAreas = new Map(
    candidates.map((candidate) => [candidate.id, area(candidate.label)])
  );
  const labelsCrowded = (
    candidate: StationLabelCandidate,
    label: ScreenRect,
    otherId: string,
    other: ScreenRect,
    maxOverlap: number
  ) =>
    crowded(
      label,
      other,
      maxOverlap,
      Math.min(area(candidate.label), primaryAreas.get(otherId) ?? area(other))
    );
  let selectedPosition: ScreenRect | undefined;
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(b.id === selectedId) - Number(a.id === selectedId) ||
      a.priority - b.priority ||
      a.id.localeCompare(b.id)
  );

  const placePrimary = (
    candidate: StationLabelCandidate,
    { layout = "compact", retain = false }: { layout?: StationLabelLayout; retain?: boolean } = {}
  ) => {
    if (layouts.has(candidate.id)) return;
    const label = layout === "full" ? (candidate.fullLabel ?? candidate.label) : candidate.label;
    const selected = candidate.id === selectedId;
    // Space freed by a disappearing chip must not reveal a different chip
    // during zoom-out. An empty history still means every station was a dot.
    if (
      !selected &&
      zoomDirection === "out" &&
      previousLayouts &&
      !previousLayouts.has(candidate.id)
    )
      return;
    if (!selected) {
      if (
        [...occupied].some(([id, rect]) =>
          labelsCrowded(
            candidate,
            label,
            id,
            rect,
            retain ? COLLAPSE_LABEL_OVERLAP : MAX_LABEL_OVERLAP
          )
        ) ||
        (selectedPosition && crowded(label, selectedPosition))
      ) {
        return;
      }
    }
    layouts.set(candidate.id, layout);
    occupied.set(candidate.id, label);
    if (selected) selectedPosition = candidate.position;
  };

  const expand = (candidate: StationLabelCandidate, wasFull: boolean) => {
    const full = candidate.fullLabel;
    if (!full || !layouts.has(candidate.id)) return;
    const selected = candidate.id === selectedId;
    const maxOverlap = wasFull ? COLLAPSE_LABEL_OVERLAP : EXPAND_LABEL_OVERLAP;
    if (
      [...occupied].some(
        ([id, rect]) => id !== candidate.id && labelsCrowded(candidate, full, id, rect, maxOverlap)
      ) ||
      (!selected && selectedPosition && crowded(full, selectedPosition, maxOverlap))
    ) {
      return;
    }
    layouts.set(candidate.id, "full");
    occupied.set(candidate.id, full);
  };

  const selected = ordered.find((candidate) => candidate.id === selectedId);
  if (selected)
    placePrimary(selected, {
      layout:
        zoomDirection === "in" && previousLayouts?.get(selected.id) === "full" ? "full" : "compact",
    });
  // When zooming in, an emerging buoy must fit around already expanded buoys.
  // Placing every wave half first can take wind away, then add it again later.
  if (zoomDirection === "in") {
    for (const candidate of ordered) {
      if (candidate.fullLabel && previousLayouts?.get(candidate.id) === "full")
        placePrimary(candidate, { layout: "full", retain: true });
    }
  }
  for (const candidate of ordered) {
    if (candidate.kind === "buoy" && candidate !== selected) placePrimary(candidate);
  }
  // Existing buoy wind keeps its space ahead of newly visible land readings.
  for (const candidate of ordered) {
    if (previousLayouts?.get(candidate.id) === "full" && layouts.get(candidate.id) !== "full")
      expand(candidate, true);
  }
  // Revealing a higher-priority wind chip must not evict an established wind chip
  // during zoom-in. Otherwise nearby stations can repeatedly trade the same space.
  if (zoomDirection === "in") {
    for (const candidate of ordered) {
      if (candidate.kind === "wind" && previousLayouts?.has(candidate.id))
        placePrimary(candidate, { retain: true });
    }
  }
  for (const candidate of ordered) {
    if (candidate.kind === "wind" && candidate !== selected) placePrimary(candidate);
  }
  if (zoomDirection !== "out") {
    for (const candidate of ordered) {
      if (layouts.get(candidate.id) === "compact") expand(candidate, false);
    }
  }

  return layouts;
}
