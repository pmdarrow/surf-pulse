import { useEffect, useRef, useState, type ComponentType, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Map as MapLibreMap } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import "./map-controls.css";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCompactElapsedTime, formatDegrees, formatDir, formatSource } from "@/lib/formatting";
import type { MapStation } from "@/lib/station-map";
import {
  StationChip,
  STATION_CHIP_ANCHOR,
  STATION_CHIP_BORDER,
  STATION_CHIP_OFFSET,
  type StationChipMeasurements,
} from "./StationChip";
import { MAP_STYLE_URL, type ChipUnits } from "./index";
import { fmtHeight, fmtPeriod, fmtWind, heightUnit, windUnit } from "./scales";
import { labelAppearance, labelZoomState, visibleStationLabels } from "./label-placement";
import { enableMacTrackpadZoom } from "./mac-trackpad-zoom";
import { addBathymetry, addLandCover, BATHYMETRY_SOURCE, LAND_COVER_SOURCE } from "./map-relief";
import { FrameRateIndicator } from "./FrameRateIndicator";
import { minimumStationPan } from "./selection-pan";

// TEMP: keep zoom scaling off during the iOS performance check.
const STATION_CHIP_ZOOM_SCALING_DISABLED = true;
const MIN_STATION_PILL_ZOOM = 4.5;
// Keep the station glyph and a little room around it clear of nearby pills.
const STATION_DOT_CLEARANCE = { x: 6, y: 4 };

export interface StationDetailsProps {
  station: MapStation;
  units: ChipUnits;
  currentTime: string;
  onClose: () => void;
  /** Attach to the details surface so the map can pan the selected chip clear of it. */
  detailsRef: RefObject<HTMLElement | null>;
}

interface Props {
  stations: MapStation[];
  units: ChipUnits;
  currentTime: string;
  /** Replace the built-in details card (used by the detail-view lab). */
  renderDetails?: ComponentType<StationDetailsProps>;
}

function direction(value: number | null) {
  return value === null ? "—" : `${formatDir(value)} ${formatDegrees(value)}`;
}

function StationDetails({ station, units, currentTime, onClose, detailsRef }: StationDetailsProps) {
  const observedAt = (label: string, timestamp: string | null) => {
    if (!timestamp) return `${label}: no readings yet`;
    const age = formatCompactElapsedTime(timestamp, currentTime);
    const stale = new Date(currentTime).getTime() - new Date(timestamp).getTime() > 90 * 60 * 1000;
    return `${label}: ${age} ago${stale ? " · stale" : ""}`;
  };
  const rows = [
    ...(station.waveOnly
      ? []
      : [
          ["Wind", `${fmtWind(station.wind?.speedKmh ?? null, units)} ${windUnit(units)}`],
          ["Wind from", direction(station.wind?.dirDeg ?? null)],
        ]),
    ...(station.wind?.gustKmh != null
      ? [["Gusts", `${fmtWind(station.wind.gustKmh, units)} ${windUnit(units)}`]]
      : []),
    ...(station.kind === "buoy"
      ? [
          [
            "Wave height",
            `${fmtHeight(station.swell?.heightM ?? null, units)} ${heightUnit(units)}`,
          ],
          ["Wave period", fmtPeriod(station.swell?.periodS ?? null)],
          ["Waves from", direction(station.swell?.dirDeg ?? null)],
        ]
      : []),
  ];

  return (
    <section
      ref={detailsRef}
      aria-label={`${station.name} details`}
      className="absolute right-3 bottom-[calc(0.75rem+var(--map-bottom-inset,0px))] left-3 z-20 max-h-[50%] overflow-y-auto rounded-lg border bg-card/95 p-4 shadow-lg backdrop-blur-sm select-text sm:right-auto sm:w-72"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{station.name}</h2>
          <p className="text-xs text-muted-foreground">
            {formatSource(station.source)} · {station.stationId}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close station details" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {!station.waveOnly && observedAt("Wind", station.windTimestamp)}
        {station.kind === "buoy" && (
          <span className={station.waveOnly ? undefined : "mt-1 block"}>
            {observedAt("Waves", station.waveTimestamp)}
          </span>
        )}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {station.webUrl && (
        <a
          href={station.webUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-block text-xs text-primary underline underline-offset-4"
        >
          Station source
        </a>
      )}
    </section>
  );
}

export function StationMap({
  stations,
  units,
  currentTime,
  renderDetails: Details = StationDetails,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const selected = stations.find((station) => station.id === selectedId);

  useEffect(() => {
    let cancelled = false;
    let dispose = () => {};

    async function initialize() {
      try {
        const lib = await import("maplibre-gl");
        const maplibre = (lib as typeof lib & { default?: typeof lib }).default ?? lib;
        const container = containerRef.current;
        if (cancelled || !container) return;
        maplibre.setWorkerUrl(workerUrl);
        const bounds = new maplibre.LngLatBounds();
        for (const station of stations) bounds.extend([station.longitude, station.latitude]);
        const padding = {
          top: 65,
          // Keep the initial station bounds within the visible map, even when
          // the canvas extends behind Safari's bottom controls.
          bottom: Math.max(100, container.getBoundingClientRect().bottom - window.innerHeight),
          left: 100,
          right: 100,
        };
        const map = new maplibre.Map({
          container,
          style: MAP_STYLE_URL,
          center: [-63.5, 44.5],
          zoom: 5,
          bearing: 0,
          dragRotate: false,
          touchPitch: false,
          attributionControl: false,
          ...(stations.length > 0 ? { bounds, fitBoundsOptions: { padding, maxZoom: 9 } } : {}),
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
          onAdd(map: MapLibreMap) {
            const control = super.onAdd(map);
            if (control instanceof HTMLDetailsElement) {
              // Set compact mode before the first source loads so MapLibre leaves it closed.
              control.classList.add("maplibregl-compact");
              control.classList.remove("maplibregl-compact-show");
              control.open = false;
            }
            return control;
          }
        }
        map.addControl(new StationAttributionControl({ compact: true }));
        map.on("click", () => setSelectedId(null));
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
        setMounted(markers);
        dispose = () => {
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
  }, [stations]);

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
    const revealStation = () => {
      const request = ++revision;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(async () => {
        frame = 0;
        // Selection lifts and enlarges the chip. Measure its final position so
        // that the pan doesn't overshoot or leave its name behind the popover.
        await Promise.allSettled(
          label.getAnimations({ subtree: true }).map((animation) => animation.finished)
        );
        if (cancelled || request !== revision) return;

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
            top: Math.max(mapRect.top, top),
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
    window.addEventListener("resize", revealStation);
    window.visualViewport?.addEventListener("resize", revealStation);
    revealStation();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", revealStation);
      window.visualViewport?.removeEventListener("resize", revealStation);
    };
  }, [mounted, selectedId, units]);

  return (
    <div className="relative isolate min-h-0 flex-1">
      <div
        ref={containerRef}
        className="station-map h-full w-full bg-muted select-none [-webkit-touch-callout:none]"
        aria-label="Wind and buoy station map"
      />
      {import.meta.env.DEV && <FrameRateIndicator />}
      {mounted.map(({ station, element, onMeasure }) =>
        createPortal(
          <button
            type="button"
            aria-label={`${station.name}, ${station.kind === "buoy" ? "buoy" : "wind station"}`}
            aria-pressed={station.id === selectedId}
            className="group/station-button block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            onClick={(event) => {
              event.stopPropagation();
              if (event.detail > 0) {
                lastStationClickRef.current = {
                  timeStamp: event.timeStamp,
                  clientX: event.clientX,
                  clientY: event.clientY,
                };
              }
              setSelectedId((current) => (current === station.id ? null : station.id));
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSelectedId(null);
            }}
          >
            <StationChip
              station={station}
              units={units}
              selected={station.id === selectedId}
              labelVisible={visibleLabels.has(station.id)}
              onMeasure={onMeasure}
            />
          </button>,
          element,
          station.id
        )
      )}
      {(loading || error) && (
        <p
          role="status"
          className="absolute top-3 right-14 left-3 z-10 w-fit max-w-[calc(100%-4rem)] rounded-md border bg-card/95 px-3 py-2 text-sm shadow-sm"
        >
          {error ?? "Loading map…"}
        </p>
      )}
      {selected && (
        <Details
          detailsRef={detailsRef}
          station={selected}
          units={units}
          currentTime={currentTime}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
