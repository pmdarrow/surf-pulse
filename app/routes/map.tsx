import { useEffect, useState } from "react";
import { and, eq, max, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { observations, stations, type Observation } from "@db/schema";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { StationMap } from "@/components/station-map/StationMap";
import type { StationPalette } from "@/components/station-map/types";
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
  const { searchParams } = new URL(request.url);
  const contrast = searchParams.get("contrast");
  const palette: StationPalette | undefined =
    contrast === "classic" || contrast === "original" || contrast === "periwinkle"
      ? contrast
      : undefined;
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
    bathymetry: searchParams.get("bathymetry") !== "0",
    landCover: searchParams.get("landcover") !== "0",
    palette,
  };
}

export default function MapPage({ loaderData }: Route.ComponentProps) {
  const [preferences, setPrefs] = useState<UserPreferences>(loaderData.preferences);

  useEffect(() => {
    if (!CSS.supports("-webkit-touch-callout", "none") || !matchMedia("(pointer: coarse)").matches)
      return;
    const root = document.documentElement;
    let previousHeight = 0;
    const update = () => {
      const portrait = matchMedia("(orientation: portrait)").matches;
      const { width, height } = window.screen;
      const screenHeight = portrait ? Math.max(width, height) : Math.min(width, height);
      if (screenHeight === previousHeight) return;
      previousHeight = screenHeight;
      // Safari's large viewport excludes the lower screen strip on iOS.
      // Extend the canvas through it while the document itself stays stationary.
      root.style.setProperty("--map-page-height", `${screenHeight}px`);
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
    <main className="station-map-page flex flex-col overflow-hidden bg-background text-foreground">
      <header className="station-map-header flex shrink-0 flex-wrap items-center justify-between gap-2 border-b py-3 select-none [-webkit-touch-callout:none]">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-8" />
          <h1 className="text-xl font-bold text-primary">Surf Pulse</h1>
        </div>
        <PreferencesDropdown preferences={preferences} onChange={handlePreferencesChange} />
      </header>
      <StationMap
        stations={loaderData.stations}
        units={preferences}
        currentTime={loaderData.currentTime}
        bathymetry={loaderData.bathymetry}
        landCover={loaderData.landCover}
        palette={loaderData.palette}
      />
    </main>
  );
}
