import { useEffect, useRef, useState } from "react";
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
  MAP_STYLE_URL,
  StationChip,
  STATION_CHIP_ANCHOR,
  STATION_CHIP_OFFSET,
  type ChipUnits,
} from "./index";
import { fmtHeight, fmtPeriod, fmtWind, heightUnit, windUnit } from "./scales";
import { labelAppearance, visibleStationLabels, type ScreenRect } from "./label-placement";
import { MapCompass } from "./MapCompass";

interface Props {
  stations: MapStation[];
  units: ChipUnits;
  currentTime: string;
}

function direction(value: number | null) {
  return value === null ? "—" : `${formatDir(value)} ${formatDegrees(value)}`;
}

function StationDetails({
  station,
  units,
  currentTime,
  onClose,
}: {
  station: MapStation;
  units: ChipUnits;
  currentTime: string;
  onClose: () => void;
}) {
  const observedAt = (label: string, timestamp: string | null) => {
    if (!timestamp) return `${label}: no readings yet`;
    const age = formatCompactElapsedTime(timestamp, currentTime);
    const stale = new Date(currentTime).getTime() - new Date(timestamp).getTime() > 90 * 60 * 1000;
    return `${label}: ${age} ago${stale ? " · stale" : ""}`;
  };
  const rows = [
    ["Wind", `${fmtWind(station.wind?.speedKmh ?? null, units)} ${windUnit(units)}`],
    ["Wind from", direction(station.wind?.dirDeg ?? null)],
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
      aria-label={`${station.name} details`}
      className="absolute right-3 bottom-[calc(2.5rem+var(--map-bottom-inset,0px))] left-3 z-20 max-h-[50%] overflow-y-auto rounded-lg border bg-card/95 p-4 shadow-lg backdrop-blur-sm sm:right-auto sm:w-72"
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
        {observedAt("Wind", station.windTimestamp)}
        {station.kind === "buoy" && (
          <span className="mt-1 block">{observedAt("Waves", station.waveTimestamp)}</span>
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

export function StationMap({ stations, units, currentTime }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const updateLabelsRef = useRef<((selectedId: string | null) => void) | null>(null);
  const [mounted, setMounted] = useState<{ station: MapStation; element: HTMLDivElement }[]>([]);
  const [visibleLabels, setVisibleLabels] = useState<Set<string>>(() => new Set());
  const [bearing, setBearing] = useState(0);
  const [compass, setCompass] = useState<{ map: MapLibreMap; element: HTMLDivElement } | null>(
    null
  );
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
        const padding = { top: 65, bottom: 100, left: 100, right: 100 };
        const map = new maplibre.Map({
          container,
          style: MAP_STYLE_URL,
          center: [-63.5, 44.5],
          zoom: 5,
          attributionControl: false,
          ...(stations.length > 0 ? { bounds, fitBoundsOptions: { padding, maxZoom: 9 } } : {}),
        });
        dispose = () => {
          map.remove();
        };
        const compassElement = document.createElement("div");
        compassElement.className = "maplibregl-ctrl station-compass-control";
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(
          {
            onAdd: () => compassElement,
            onRemove: () => compassElement.remove(),
          },
          "top-right"
        );
        setCompass({ map, element: compassElement });
        setBearing(map.getBearing());
        map.on("rotate", () => setBearing(map.getBearing()));
        map.on("click", () => setSelectedId(null));
        map.on("load", () => {
          setLoading(false);
          setError(null);
        });
        map.on("error", () => {
          setLoading(false);
          setError("Some map tiles could not load. Reload the page to try again.");
        });

        const markers = stations.map((station) => {
          const element = document.createElement("div");
          const marker = new maplibre.Marker({
            element,
            anchor: STATION_CHIP_ANCHOR,
            offset: STATION_CHIP_OFFSET,
          })
            .setLngLat([station.longitude, station.latitude])
            .addTo(map);
          return { station, element, marker };
        });
        let frame = 0;
        let activeId: string | null = null;
        const updateLabels = () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            if (cancelled) return;
            const zoom = map.getZoom();
            const appearance = labelAppearance(zoom);
            // Update before measuring so collision checks use the scaled label sizes.
            container.style.setProperty("--station-label-scale", String(appearance.scale));
            container.style.setProperty("--station-label-opacity", String(appearance.opacity));
            const mapRect = container.getBoundingClientRect();
            const relativeRect = (rect: DOMRect): ScreenRect => ({
              left: rect.left - mapRect.left,
              top: rect.top - mapRect.top,
              right: rect.right - mapRect.left,
              bottom: rect.bottom - mapRect.top,
            });
            const candidates = markers.flatMap(({ station, element }) => {
              const label = element.querySelector<HTMLElement>("[data-station-label]");
              if (!label) return [];
              return [
                {
                  id: station.id,
                  label: relativeRect(label.getBoundingClientRect()),
                  position: relativeRect(element.getBoundingClientRect()),
                  priority: (station.stale ? 2 : 0) + (station.kind === "buoy" ? 0 : 1),
                },
              ];
            });
            const obstacles = Array.from(
              container.querySelectorAll<HTMLElement>(".maplibregl-ctrl")
            ).map((control) => relativeRect(control.getBoundingClientRect()));
            const next = visibleStationLabels(candidates, {
              zoom,
              viewport: { left: 4, top: 4, right: mapRect.width - 4, bottom: mapRect.height - 4 },
              selectedId: activeId,
              obstacles,
            });
            setVisibleLabels((previous) =>
              previous.size === next.size && [...next].every((id) => previous.has(id))
                ? previous
                : next
            );
          });
        };
        updateLabelsRef.current = (id) => {
          activeId = id;
          updateLabels();
        };
        map.on("move", updateLabels);
        map.on("resize", updateLabels);
        const observer = new ResizeObserver(() => {
          map.resize();
          updateLabels();
        });
        observer.observe(container);
        setMounted(markers);
        dispose = () => {
          cancelAnimationFrame(frame);
          observer.disconnect();
          markers.forEach(({ marker }) => marker.remove());
          map.remove();
          updateLabelsRef.current = null;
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
    for (const { station, element } of mounted) {
      element.style.zIndex = station.id === selectedId ? "10" : station.kind === "buoy" ? "2" : "1";
    }
    updateLabelsRef.current?.(selectedId);
  }, [mounted, selectedId, units]);

  return (
    <div className="relative isolate min-h-0 flex-1">
      <div
        ref={containerRef}
        className="station-map h-full w-full bg-muted"
        aria-label="Wind and buoy station map"
      />
      {compass && createPortal(<MapCompass map={compass.map} bearing={bearing} />, compass.element)}
      {mounted.map(({ station, element }) =>
        createPortal(
          <button
            type="button"
            aria-label={`${station.name}, ${station.kind === "buoy" ? "buoy" : "wind station"}`}
            aria-pressed={station.id === selectedId}
            className="block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            onClick={(event) => {
              event.stopPropagation();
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
              mapBearing={bearing}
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
        <StationDetails
          station={selected}
          units={units}
          currentTime={currentTime}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
