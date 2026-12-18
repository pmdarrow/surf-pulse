import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { createPortal } from "react-dom";
import { useLinkClickHandler } from "react-router";
import type { Map as MapLibreMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./map-controls.css";
import type { MapStation } from "@/lib/station-map";
import { dataSourcesPath } from "@/lib/urls";
import {
  StationChip,
  STATION_CHIP_ANCHOR,
  STATION_CHIP_BORDER,
  STATION_CHIP_OFFSET,
  type StationChipMeasurements,
} from "./StationChip";
import { MAP_STYLE_URL } from "./index";
import { labelAppearance, labelZoomState, visibleStationLabels } from "./label-placement";
import { enableMacTrackpadZoom } from "./mac-trackpad-zoom";
import { mapHeaderClearance } from "./map-insets";
import { addBathymetry, addLandCover, BATHYMETRY_SOURCE, LAND_COVER_SOURCE } from "./map-relief";
import { MapLoading } from "./MapLoading";
import { applyMapColours } from "./map-colours";
import { minimumStationPan } from "./selection-pan";
import {
  loadStationHistoryCharts,
  StationDetails,
  type StationDetailsProps,
} from "./StationDetails";

export type { StationDetailsProps } from "./StationDetails";

// TEMP: keep zoom scaling off during the iOS performance check.
const STATION_CHIP_ZOOM_SCALING_DISABLED = true;
const MIN_STATION_PILL_ZOOM = 4.5;
// Keep the station glyph and a little room around it clear of nearby pills.
const STATION_DOT_CLEARANCE = { x: 6, y: 4 };
const MAP_VIEW_KEY = "surf-pulse:map-view";
const MAP_VIEW_SAVE_DELAY_MS = 150;

type MapView = { center: [number, number]; zoom: number };
/**
 * What a first-time visitor sees: Nova Scotia with the Bay of Fundy, Cape Breton and
 * the offshore buoys to the south. A narrow screen zooms out to fit the same area.
 */
const FIRST_VIEW_BOUNDS: [[number, number], [number, number]] = [
  [-67.1, 42.2],
  [-58.7, 47.4],
];

function readSavedMapView(): MapView | undefined {
  try {
    const view = JSON.parse(
      localStorage.getItem(MAP_VIEW_KEY) ?? "null"
    ) as Partial<MapView> | null;
    if (!Array.isArray(view?.center) || view.center.length !== 2) return;
    const [lng, lat] = view.center;
    const { zoom } = view;
    if (
      !Number.isFinite(lng) ||
      Math.abs(lng) > 180 ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      typeof zoom !== "number" ||
      !Number.isFinite(zoom)
    )
      return;
    return { center: [lng, lat], zoom };
  } catch {
    // The default view also works when browser storage is unavailable.
  }
}

function persistMapView(map: MapLibreMap) {
  const snapshot = () =>
    JSON.stringify({ center: map.getCenter().wrap().toArray(), zoom: map.getZoom() });
  let previous = snapshot();
  let saveTimer: number | undefined;
  const save = () => {
    const view = snapshot();
    if (view === previous) return;
    try {
      localStorage.setItem(MAP_VIEW_KEY, view);
      previous = view;
    } catch {
      // Storage restrictions should not interrupt map interaction.
    }
  };

  const scheduleSave = () => {
    // The custom trackpad zoom emits moveend on each changed frame.
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = undefined;
      if (!map.isMoving()) save();
    }, MAP_VIEW_SAVE_DELAY_MS);
  };
  const flushSave = () => {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    save();
  };

  map.on("moveend", scheduleSave);
  window.addEventListener("pagehide", flushSave);
  return () => {
    map.off("moveend", scheduleSave);
    window.removeEventListener("pagehide", flushSave);
    flushSave();
  };
}

interface Props {
  stations: MapStation[];
  units: StationDetailsProps["units"];
  currentTime: string;
  /** The station whose details are open, when the page keeps it in the address. */
  selectedStationId?: string | null;
  onSelectionChange?: (id: string | null) => void;
  favouriteIds?: readonly string[];
  onToggleFavourite?: (id: string) => void;
  /** Passed through to the details view: chart or table, and the day being shown. */
  details?: Pick<
    StationDetailsProps,
    "view" | "onViewChange" | "pastDate" | "timeZone" | "today" | "until" | "centerTime"
  >;
  /** Replace the built-in details view (used by the detail-view lab). */
  renderDetails?: ComponentType<StationDetailsProps>;
}

export function StationMap({
  stations,
  units,
  currentTime,
  selectedStationId,
  onSelectionChange,
  favouriteIds,
  onToggleFavourite,
  details,
  renderDetails: Details = StationDetails,
}: Props) {
  const openSources = useLinkClickHandler<HTMLDivElement>(dataSourcesPath(), {
    state: { fromSurfPulse: true },
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const dismissDetailsRef = useRef<(() => void) | null>(null);
  const lastStationClickRef = useRef<{
    timeStamp: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [mounted, setMounted] = useState<
    {
      station: MapStation;
      element: HTMLDivElement;
      onMeasure: (size: StationChipMeasurements) => void;
    }[]
  >([]);
  const [visibleLabels, setVisibleLabels] = useState<Set<string>>(() => new Set());
  const [selection, setSelection] = useState<{
    id: string;
    animateEntrance: boolean;
    closing?: boolean;
  } | null>(() =>
    selectedStationId && stations.some(({ id }) => id === selectedStationId)
      ? { id: selectedStationId, animateEntrance: false }
      : null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const selectedId = selection?.closing ? undefined : selection?.id;
  const detailStation = stations.find((station) => station.id === selection?.id);
  // The map and its markers are built from where the stations are. New readings
  // for the same stations, such as another day's, only re-render the pills.
  const placements = useMemo(
    () => stations.map(({ id, longitude, latitude }) => `${id}@${longitude},${latitude}`).join("|"),
    [stations]
  );
  const latestStations = useRef(stations);
  useLayoutEffect(() => {
    latestStations.current = stations;
  }, [stations]);
  const requestDetailsClose = useCallback(() => {
    const dismiss = dismissDetailsRef.current;
    if (dismiss) dismiss();
    else setSelection(null);
  }, []);
  const startDetailsClose = useCallback(() => {
    setSelection((current) =>
      current && current === selection && !current.closing ? { ...current, closing: true } : current
    );
  }, [selection]);
  const finishDetailsClose = useCallback(() => {
    setSelection((current) => (current === selection ? null : current));
  }, [selection]);

  // Keep the page's address and the open station in step, in both directions.
  const openId = selectedId ?? null;
  const syncedId = useRef(openId);
  useEffect(() => {
    if (syncedId.current === openId) return;
    syncedId.current = openId;
    onSelectionChange?.(openId);
  }, [openId, onSelectionChange]);
  useEffect(() => {
    if (selectedStationId === undefined) return;
    const target = selectedStationId ?? null;
    if (target === syncedId.current) return;
    syncedId.current = target;
    if (target === null) requestDetailsClose();
    else setSelection((current) => ({ id: target, animateEntrance: current === null }));
  }, [selectedStationId, requestDetailsClose]);

  useEffect(() => {
    let cancelled = false;
    let dispose = () => {};

    async function initialize() {
      try {
        const lib = await import("maplibre-gl");
        const maplibre = (lib as typeof lib & { default?: typeof lib }).default ?? lib;
        const container = containerRef.current;
        if (cancelled || !container) return;
        const stations = latestStations.current;
        maplibre.setWorkerUrl(workerUrl);
        const savedView = readSavedMapView();
        const padding = {
          top: 65 + mapHeaderClearance(container),
          // Keep the first view within the visible map, even when the canvas
          // extends behind Safari's bottom controls.
          bottom: Math.max(100, container.getBoundingClientRect().bottom - window.innerHeight),
          // Room for the pills of the stations nearest the sides.
          left: 32,
          right: 32,
        };
        const map = new maplibre.Map({
          container,
          style: MAP_STYLE_URL,
          bearing: 0,
          dragRotate: false,
          touchPitch: false,
          attributionControl: false,
          ...(savedView ?? {
            bounds: FIRST_VIEW_BOUNDS,
            fitBoundsOptions: { padding, maxZoom: 6 },
          }),
        });
        mapRef.current = map;
        // Keep the map north-up while retaining pinch zoom and keyboard pan/zoom.
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
        dispose = () => {
          mapRef.current = null;
          map.remove();
        };
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        class StationAttributionControl extends maplibre.AttributionControl {
          private stopClosingOutside = () => {};

          onAdd(map: MapLibreMap) {
            const control = super.onAdd(map);
            if (control instanceof HTMLDetailsElement) {
              // Set compact mode before the first source loads so MapLibre leaves it closed.
              control.classList.add("maplibregl-compact");
              control.classList.remove("maplibregl-compact-show");
              control.open = false;
              // A tap anywhere else closes the credits, the way MapLibre's own button does.
              const closeOutside = (event: PointerEvent) => {
                if (
                  !control.open ||
                  (event.target instanceof Node && control.contains(event.target))
                )
                  return;
                control.classList.remove("maplibregl-compact-show");
                control.open = false;
              };
              document.addEventListener("pointerdown", closeOutside, true);
              this.stopClosingOutside = () =>
                document.removeEventListener("pointerdown", closeOutside, true);
            }
            return control;
          }

          onRemove() {
            this.stopClosingOutside();
            super.onRemove();
          }
        }
        map.addControl(
          new StationAttributionControl({
            compact: true,
            customAttribution: `<a href="${dataSourcesPath()}">Data sources &amp; licences</a>`,
          })
        );
        map.on("click", requestDetailsClose);
        const isStationTarget = (target: EventTarget | null) =>
          target instanceof Element && target.closest("[data-station-id]") !== null;
        map.on("dblclick", (event) => {
          const original = event.originalEvent;
          const lastClick = lastStationClickRef.current;
          // Lift can move the chip away from the second click; that still belongs
          // to the station interaction, rather than starting a map zoom.
          const repeatsStationClick =
            lastClick &&
            original.timeStamp >= lastClick.timeStamp &&
            original.timeStamp - lastClick.timeStamp < 500 &&
            Math.hypot(original.clientX - lastClick.clientX, original.clientY - lastClick.clientY) <
              30;
          if (isStationTarget(original.target) || repeatsStationClick) event.preventDefault();
        });
        let stationTouch = false;
        map.on("touchstart", (event) => {
          // Reset double-tap recognition for station touches while leaving pan
          // and pinch handlers active.
          if (
            event.originalEvent.touches.length === 1 &&
            isStationTarget(event.originalEvent.target) &&
            map.doubleClickZoom.isEnabled()
          ) {
            map.doubleClickZoom.disable();
            stationTouch = true;
          }
        });
        const restoreDoubleClickZoom = () => {
          if (!stationTouch) return;
          map.doubleClickZoom.enable();
          stationTouch = false;
        };
        map.on("touchend", (event) => {
          if (event.originalEvent.touches.length === 0) restoreDoubleClickZoom();
        });
        map.on("touchcancel", restoreDoubleClickZoom);
        map.on("load", () => {
          setLoading(false);
          setError(null);
          addLandCover(map);
          addBathymetry(map);
          applyMapColours(map);
        });
        map.on("error", (event) => {
          if (
            "sourceId" in event &&
            (event.sourceId === BATHYMETRY_SOURCE || event.sourceId === LAND_COVER_SOURCE)
          )
            return;
          setLoading(false);
          setError("Some map tiles could not load. Reload the page to try again.");
        });

        const measurements = new Map<
          string,
          { size: StationChipMeasurements; chip: HTMLElement }
        >();
        let measurementVersion = 0;
        const markers = stations.map((station) => {
          const element = document.createElement("div");
          element.dataset.stationId = station.id;
          const marker = new maplibre.Marker({
            element,
            anchor: STATION_CHIP_ANCHOR,
            offset: STATION_CHIP_OFFSET,
            subpixelPositioning: true,
          })
            .setLngLat([station.longitude, station.latitude])
            .addTo(map);
          const onMeasure = (size: StationChipMeasurements) => {
            if (cancelled) return;
            const chip = element.querySelector<HTMLElement>("[data-station-chip]");
            if (!chip) return;
            if (previousScale !== undefined && measurements.get(station.id)?.chip !== chip)
              chip.style.scale = String(previousScale);
            measurements.set(station.id, { size, chip });
            measurementVersion++;
            updateLabels();
          };
          return { station, element, marker, onMeasure };
        });
        let frame = 0;
        let previousVisible: Set<string> | undefined;
        let previousScale: number | undefined;
        let zoomState: ReturnType<typeof labelZoomState> | undefined;
        let previousView:
          { zoom: number; bearing: number; pitch: number; measurements: number } | undefined;
        const updateLabels = () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (cancelled) return;
            const zoom = map.getZoom();
            const bearing = map.getBearing();
            const pitch = map.getPitch();
            const lastView = previousView;
            const sameGeometry =
              lastView?.bearing === bearing &&
              lastView.pitch === pitch &&
              lastView.measurements === measurementVersion;
            // A pan or pause at the same zoom keeps the current pills.
            if (sameGeometry && lastView.zoom === zoom) return;
            const appearance = STATION_CHIP_ZOOM_SCALING_DISABLED
              ? { scale: 1 }
              : labelAppearance(zoom);
            if (previousScale !== appearance.scale) {
              const scale = String(appearance.scale);
              // Scale only each marker root, avoiding an inherited variable that
              // invalidates styles throughout every chip on each zoom frame.
              for (const { chip } of measurements.values()) chip.style.scale = scale;
              previousScale = appearance.scale;
            }
            const candidates = markers.flatMap(({ station, marker }) => {
              const measured = measurements.get(station.id);
              if (!measured) return [];
              const { size } = measured;
              const position = map.project(marker.getLngLat());
              // Use the resting pill bounds. Focus is drawn above this layout.
              const halfWidth = (size.width / 2 + STATION_CHIP_BORDER) * appearance.scale;
              const halfHeight = (size.height / 2 + STATION_CHIP_BORDER) * appearance.scale;
              const dotHalfWidth = STATION_DOT_CLEARANCE.x * appearance.scale;
              const dotHalfHeight = STATION_DOT_CLEARANCE.y * appearance.scale;
              return [
                {
                  id: station.id,
                  dot: {
                    left: position.x - dotHalfWidth,
                    right: position.x + dotHalfWidth,
                    top: position.y - dotHalfHeight,
                    bottom: position.y + dotHalfHeight,
                  },
                  label: {
                    left: position.x - halfWidth,
                    right: position.x + halfWidth,
                    top: position.y - halfHeight,
                    bottom: position.y + halfHeight,
                  },
                },
              ];
            });
            // Check overlap once all marker portals have reported their sizes.
            if (candidates.length !== markers.length) return;
            zoomState = labelZoomState(zoom, zoomState);
            const lastVisible = previousVisible;
            const next =
              zoom < MIN_STATION_PILL_ZOOM
                ? new Set<string>()
                : visibleStationLabels(candidates, {
                    previousVisible: lastVisible,
                    zoomDirection: zoomState.direction,
                  });
            previousView = {
              zoom,
              bearing,
              pitch,
              measurements: measurementVersion,
            };
            const unchanged =
              lastVisible?.size === next.size && [...next].every((id) => lastVisible.has(id));
            previousVisible = next;
            if (!unchanged) setVisibleLabels(next);
          });
        };
        const invalidateLabels = () => {
          previousView = undefined;
          updateLabels();
        };
        map.on("move", updateLabels);
        map.on("moveend", updateLabels);
        map.on("resize", invalidateLabels);
        const observer = new ResizeObserver(() => {
          map.resize();
          updateLabels();
        });
        observer.observe(container);
        const disableMacTrackpadZoom = enableMacTrackpadZoom(map);
        const stopPersistingView = persistMapView(map);
        setMounted(markers);
        dispose = () => {
          stopPersistingView();
          disableMacTrackpadZoom();
          cancelAnimationFrame(frame);
          observer.disconnect();
          markers.forEach(({ marker }) => marker.remove());
          map.remove();
          mapRef.current = null;
        };
      } catch {
        if (!cancelled) {
          setLoading(false);
          setError("The map could not start. Check that WebGL is available in your browser.");
        }
      }
    }

    void initialize();
    return () => {
      cancelled = true;
      dispose();
    };
    // `placements` stands in for the stations this effect reads through the ref.
  }, [placements, requestDetailsClose]);

  useEffect(() => {
    if (loading || error || stations.length === 0 || Details !== StationDetails) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    if (connection?.saveData) return;

    const loadCharts = () => void loadStationHistoryCharts().catch(() => {});
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(loadCharts);
      return () => window.cancelIdleCallback(idle);
    }
    const timer = window.setTimeout(loadCharts, 500);
    return () => window.clearTimeout(timer);
  }, [Details, error, loading, stations.length]);

  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    const details = detailsRef.current;
    const marker = mounted.find(({ station }) => station.id === selectedId);
    const label = marker?.element.querySelector<HTMLElement>("[data-station-label]");
    const name = label?.querySelector<HTMLElement>("[data-station-name]");
    if (!map || !container || !details || !label || !name) return;

    let cancelled = false;
    let frame = 0;
    let revision = 0;
    const sheetIsMoving = () =>
      details.dataset.dragging === "true" || details.dataset.position === "closed";
    const revealStation = () => {
      if (sheetIsMoving()) return;
      const request = ++revision;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(async () => {
        frame = 0;
        // Selection lifts and enlarges the chip. Measure its final position so
        // that the pan doesn't overshoot or leave its name behind the popover.
        const animations = [...label.getAnimations({ subtree: true }), ...details.getAnimations()];
        await Promise.allSettled(animations.map((animation) => animation.finished));
        if (cancelled || request !== revision || sheetIsMoving()) return;

        const chipRect = label.getBoundingClientRect();
        const nameRect = name.getBoundingClientRect();
        const mapRect = container.getBoundingClientRect();
        const viewport = window.visualViewport;
        const left = viewport?.offsetLeft ?? 0;
        const top = viewport?.offsetTop ?? 0;
        const [dx, dy] = minimumStationPan(
          {
            left: Math.min(chipRect.left, nameRect.left),
            right: Math.max(chipRect.right, nameRect.right),
            top: Math.min(chipRect.top, nameRect.top),
            bottom: Math.max(chipRect.bottom, nameRect.bottom),
          },
          details.getBoundingClientRect(),
          {
            left: Math.max(mapRect.left, left),
            right: Math.min(mapRect.right, left + (viewport?.width ?? window.innerWidth)),
            top: Math.max(mapRect.top + mapHeaderClearance(container), top),
            bottom: Math.min(mapRect.bottom, top + (viewport?.height ?? window.innerHeight)),
          }
        );
        // panBy moves the camera; the marker moves in the opposite direction.
        if (dx || dy) map.panBy([-dx, -dy], { duration: 200 });
      });
    };
    const observer = new ResizeObserver(revealStation);
    observer.observe(details);
    observer.observe(container);
    observer.observe(label);
    observer.observe(name);
    // A sheet snap changes its screen position without resizing its outer box.
    const sheetObserver = new MutationObserver(revealStation);
    sheetObserver.observe(details, {
      attributeFilter: ["data-position", "data-dragging"],
    });
    window.addEventListener("resize", revealStation);
    window.visualViewport?.addEventListener("resize", revealStation);
    revealStation();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      sheetObserver.disconnect();
      window.removeEventListener("resize", revealStation);
      window.visualViewport?.removeEventListener("resize", revealStation);
    };
  }, [mounted, selectedId, units, Details]);

  return (
    <div className="relative min-h-0 flex-1 md:isolate">
      <div
        ref={containerRef}
        onClick={(event) => {
          // MapLibre builds the link. Use client navigation to keep this map mounted.
          if (
            event.target instanceof HTMLAnchorElement &&
            event.target.getAttribute("href") === dataSourcesPath()
          ) {
            openSources(event);
          }
        }}
        className="station-map h-full w-full bg-muted select-none [-webkit-touch-callout:none] max-md:isolate [&_.maplibregl-ctrl-top-right]:top-[var(--map-header-clearance,0px)]!"
        aria-label="Wind and buoy station map"
      />
      {mounted.map(({ station: placed, element, onMeasure }) => {
        // Markers keep their place; the readings come from the latest data.
        const station = stations.find(({ id }) => id === placed.id) ?? placed;
        return createPortal(
          <button
            type="button"
            aria-label={`${station.name}, ${station.kind === "buoy" ? "buoy" : "wind station"}`}
            aria-pressed={station.id === selectedId}
            className="group/station-button control-focus block rounded-full"
            onClick={(event) => {
              event.stopPropagation();
              if (event.detail > 0) {
                lastStationClickRef.current = {
                  timeStamp: event.timeStamp,
                  clientX: event.clientX,
                  clientY: event.clientY,
                };
              }
              if (station.id === selection?.id) {
                requestDetailsClose();
                return;
              }
              setSelection((current) => ({
                id: station.id,
                animateEntrance: current === null || !stations.some(({ id }) => id === current.id),
              }));
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") requestDetailsClose();
            }}
          >
            <StationChip
              station={station}
              units={units}
              selected={station.id === selectedId}
              labelVisible={visibleLabels.has(station.id)}
              favourite={favouriteIds?.includes(station.id)}
              onMeasure={onMeasure}
            />
          </button>,
          element,
          station.id
        );
      })}
      {/* Until the map draws, its water shimmers in its place, then fades to the real map. */}
      <MapLoading done={!loading || !!error} />
      {/* A problem needs words. On phones the notice sits above the tab bar. */}
      {error && (
        <p
          role="status"
          className="control-surface absolute right-14 bottom-[calc(0.75rem+var(--map-corner-inset,var(--map-content-bottom-inset)))] left-[max(calc(0.75rem+var(--map-corner-inset,0px)),env(safe-area-inset-left,0px))] z-10 w-fit rounded-2xl px-3.5 py-2 text-xs leading-4 font-semibold max-md:bottom-[calc(4.125rem+var(--map-content-bottom-inset))]"
        >
          {error}
        </p>
      )}
      {selection && detailStation && (
        <Details
          key={detailStation.id}
          animateEntrance={selection.animateEntrance}
          detailsRef={detailsRef}
          dismissRef={dismissDetailsRef}
          station={detailStation}
          units={units}
          currentTime={currentTime}
          favourite={favouriteIds ? favouriteIds.includes(detailStation.id) : undefined}
          onToggleFavourite={
            onToggleFavourite ? () => onToggleFavourite(detailStation.id) : undefined
          }
          {...details}
          onCloseStart={startDetailsClose}
          onClose={finishDetailsClose}
        />
      )}
    </div>
  );
}
