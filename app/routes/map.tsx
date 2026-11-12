import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { and, eq, max, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { observations, stations, type Observation } from "@db/schema";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { StationMap } from "@/components/station-map/StationMap";
import { parsePreferences, setPreferences, type UserPreferences } from "@/lib/preferences";
import { toMapStation } from "@/lib/station-map";
import { TRACKED_STATIONS, stationKey } from "@/lib/stations";
import { cloudflareContext } from "@/lib/cloudflare-context";
import type { Route } from "./+types/map";

export function meta() {
  return [{ title: "Station Map · Surf Pulse" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const latestTimes = db
    .select({
      source: observations.source,
      stationId: observations.stationId,
      timestamp: max(observations.timestamp).as("latest_timestamp"),
      windTimestamp: sql<string>`max(case when
        ${observations.windSpeedKmh} is not null or ${observations.windGustKmh} is not null
        or ${observations.windDirDeg} is not null then ${observations.timestamp} end)`.as(
        "latest_wind_timestamp"
      ),
      waveTimestamp: sql<string>`max(case when
        ${observations.sigWaveHeightM} is not null or ${observations.peakWavePeriodS} is not null
        or ${observations.sigWavePeriodS} is not null or ${observations.meanWavePeriodS} is not null
        or ${observations.maxWavePeriodS} is not null
        or ${observations.waveDirDeg} is not null then ${observations.timestamp} end)`.as(
        "latest_wave_timestamp"
      ),
    })
    .from(observations)
    .where(
      or(
        ...TRACKED_STATIONS.map((s) =>
          and(eq(observations.source, s.source), eq(observations.stationId, s.stationId))
        )
      )
    )
    .groupBy(observations.source, observations.stationId)
    .as("latest_times");

  const [metadata, readings] = await Promise.all([
    db
      .select()
      .from(stations)
      .where(
        or(
          ...TRACKED_STATIONS.map((s) =>
            and(eq(stations.source, s.source), eq(stations.stationId, s.stationId))
          )
        )
      ),
    db
      .select({ observation: observations })
      .from(observations)
      .innerJoin(
        latestTimes,
        and(
          eq(observations.source, latestTimes.source),
          eq(observations.stationId, latestTimes.stationId),
          or(
            eq(observations.timestamp, latestTimes.timestamp),
            eq(observations.timestamp, latestTimes.windTimestamp),
            eq(observations.timestamp, latestTimes.waveTimestamp)
          )
        )
      ),
  ]);

  const metadataById = new Map(metadata.map((station) => [stationKey(station), station]));
  const readingsById = new Map<string, Observation[]>();
  for (const { observation } of readings) {
    const key = stationKey(observation);
    const group = readingsById.get(key) ?? [];
    group.push(observation);
    readingsById.set(key, group);
  }
  const mapStations = TRACKED_STATIONS.map((tracked) =>
    toMapStation(
      tracked,
      metadataById.get(stationKey(tracked)),
      readingsById.get(stationKey(tracked)) ?? [],
      now
    )
  ).filter((station) => station !== null);

  return {
    stations: mapStations,
    missingLocations: TRACKED_STATIONS.length - mapStations.length,
    preferences: parsePreferences(request.headers.get("Cookie")),
    currentTime: now.toISOString(),
  };
}

export default function MapPage({ loaderData }: Route.ComponentProps) {
  const [preferences, setPrefs] = useState<UserPreferences>(loaderData.preferences);
  const headerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const page = header?.parentElement;
    if (!header || !page) return;
    const update = () =>
      page.style.setProperty("--map-header-clearance", `${header.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => {
      observer.disconnect();
      page.style.removeProperty("--map-header-clearance");
    };
  }, []);

  useEffect(() => {
    if (!CSS.supports("-webkit-touch-callout", "none") || !matchMedia("(pointer: coarse)").matches)
      return;
    const root = document.documentElement;
    const standalone = matchMedia("(display-mode: standalone)").matches;
    let previousHeight = 0;
    const update = () => {
      const portrait = matchMedia("(orientation: portrait)").matches;
      const { width, height } = window.screen;
      // Safari tabs extend the canvas behind their toolbar. Home Screen apps can
      // have a shorter web view inset by the system status bar.
      const pageHeight = standalone
        ? window.innerHeight
        : portrait
          ? Math.max(width, height)
          : Math.min(width, height);
      if (pageHeight === previousHeight) return;
      previousHeight = pageHeight;
      root.style.setProperty("--map-page-height", `${pageHeight}px`);
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      root.style.removeProperty("--map-page-height");
    };
  }, []);

  const handlePreferencesChange = (next: UserPreferences) => {
    setPrefs(next);
    setPreferences(next);
  };

  return (
    <main className="station-map-page relative isolate flex flex-col overflow-hidden bg-background text-foreground">
      <header
        ref={headerRef}
        className="station-map-header pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-2 py-3 select-none [-webkit-touch-callout:none]"
      >
        <h1 className="control-surface flex h-8 items-center gap-2 pr-3 pl-1 text-lg leading-none font-bold whitespace-nowrap text-primary">
          <svg
            aria-hidden="true"
            className="size-6 shrink-0"
            viewBox="0 0 32 32"
            fill="none"
            stroke="url(#map-brand-wave)"
            strokeLinecap="round"
          >
            <defs>
              <linearGradient id="map-brand-wave" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="100%" stopColor="#0891b2" />
              </linearGradient>
            </defs>
            <path d="M4 18 Q8 12, 12 16 T20 14 T28 16" strokeWidth="3" />
            <path d="M4 22 Q8 16, 12 20 T20 18 T28 20" strokeWidth="2.5" opacity="0.7" />
          </svg>
          Surf Pulse
        </h1>
        <div className="pointer-events-auto">
          <PreferencesDropdown preferences={preferences} onChange={handlePreferencesChange} />
        </div>
      </header>
      <StationMap
        stations={loaderData.stations}
        units={preferences}
        currentTime={loaderData.currentTime}
      />
    </main>
  );
}
