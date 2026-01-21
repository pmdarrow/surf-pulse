import { useState } from "react";
import { drizzle } from "drizzle-orm/d1";
import { and, desc, eq, gte, or } from "drizzle-orm";
import { observations, stations, type Observation, type Station } from "@db/schema";
import { ObservationsTable } from "@/components/ObservationsTable";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import {
  parsePreferences,
  setPreferences,
  applyTheme,
  type UserPreferences,
} from "@/lib/preferences";
import type { Route } from "./+types/home";

const DESCRIPTION = "Surf conditions tracker - aggregates wave and wind data for surf decisions";
const OG_IMAGE = "https://surf-pulse.pmdarrow.workers.dev/og-image.png";

export function meta() {
  return [
    { title: "Surf Pulse" },
    { name: "description", content: DESCRIPTION },
    // Open Graph (Facebook, iMessage, Slack, etc.)
    { property: "og:title", content: "Surf Pulse" },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:image", content: OG_IMAGE },
    { property: "og:type", content: "website" },
    // Twitter
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: "Surf Pulse" },
    { name: "twitter:description", content: DESCRIPTION },
    { name: "twitter:image", content: OG_IMAGE },
  ];
}

type Source = "environment_canada" | "smart_atlantic" | "luna_ocean" | "ndbc";

const STATION_ORDER: { source: Source; stationId: string }[] = [
  { source: "environment_canada", stationId: "44258" }, // Halifax Harbour
  { source: "smart_atlantic", stationId: "SMA_halifax" }, // Herring Cove
  { source: "luna_ocean", stationId: "SPOT-31011C" }, // Wine Harbour
  { source: "environment_canada", stationId: "CAOS" }, // Osborne Head
  { source: "ndbc", stationId: "44011" }, // Georges Bank
  { source: "environment_canada", stationId: "44150" },
  { source: "environment_canada", stationId: "44137" },
  { source: "environment_canada", stationId: "44139" },
];

const stationKey = (s: { source: string; stationId: string }) => `${s.source}:${s.stationId}`;

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const preferences = parsePreferences(request.headers.get("Cookie"));
  const now = new Date();

  // Build filters for both queries
  const stationFilters = STATION_ORDER.map((s) =>
    and(eq(stations.source, s.source), eq(stations.stationId, s.stationId))
  );
  const observationFilters = STATION_ORDER.map((s) =>
    and(eq(observations.source, s.source), eq(observations.stationId, s.stationId))
  );

  // Get observations from the last 8 hours
  const eightHoursAgo = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();

  // Run both queries in parallel to reduce wall time
  const [displayStations, recentObservations] = await Promise.all([
    db
      .select()
      .from(stations)
      .where(or(...stationFilters)),
    db
      .select()
      .from(observations)
      .where(and(gte(observations.timestamp, eightHoursAgo), or(...observationFilters)))
      .orderBy(desc(observations.timestamp)),
  ]);

  // Create a map for quick lookup
  const stationMap = new Map<string, Station>();
  for (const station of displayStations) {
    stationMap.set(stationKey(station), station);
  }

  // Group observations by station
  const observationsByStation = new Map<string, Observation[]>();
  for (const obs of recentObservations) {
    const key = stationKey(obs);
    if (!observationsByStation.has(key)) {
      observationsByStation.set(key, []);
    }
    observationsByStation.get(key)!.push(obs);
  }

  // Build station data in the defined order
  const stationData = STATION_ORDER.map((s) => {
    const key = stationKey(s);
    return {
      station: stationMap.get(key),
      observations: observationsByStation.get(key) ?? [],
    };
  }).filter((s) => s.station && s.observations.length > 0) as {
    station: Station;
    observations: Observation[];
  }[];

  // Log what we're serving - helps debug "why wasn't X showing at time Y"
  const latestByStation = stationData.map(({ station, observations: obs }) => {
    const latest = obs[0]; // Already sorted desc by timestamp
    const ageMinutes = latest
      ? Math.round((now.getTime() - new Date(latest.timestamp).getTime()) / 1000 / 60)
      : null;
    return {
      station: stationKey(station),
      latest: latest?.timestamp ?? null,
      ageMinutes,
      count: obs.length,
    };
  });

  // Log summary for all stations
  console.log(
    `[loader] Serving at ${now.toISOString()}, latest observations: ${JSON.stringify(latestByStation)}`
  );

  // Warn if any station has stale data (>90 min for buoys)
  for (const { station, ageMinutes } of latestByStation) {
    if (ageMinutes !== null && ageMinutes > 90) {
      console.warn(`[loader] STALE: ${station} latest observation is ${ageMinutes} minutes old`);
    }
  }

  return { stationData, preferences, timezone: context.cloudflare.timezone };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { stationData, preferences: initialPreferences, timezone } = loaderData;
  const [preferences, setPrefs] = useState<UserPreferences>(initialPreferences);

  const handlePreferencesChange = (newPreferences: UserPreferences) => {
    setPrefs(newPreferences);
    setPreferences(newPreferences); // Save to cookie
    applyTheme(newPreferences.theme); // Apply theme immediately
  };

  if (stationData.length === 0) {
    return (
      <main className="min-h-screen bg-background px-4 py-6 sm:p-8 text-foreground overflow-x-hidden">
        <div className="w-fit max-w-full mx-auto">
          <header className="mb-6 sm:mb-8">
            <h1 className="flex items-center gap-3 text-3xl sm:text-4xl font-bold text-cyan-500">
              <img src="/favicon.svg" alt="" className="h-8 w-8 sm:h-10 sm:w-10" />
              Surf Pulse
              <PreferencesDropdown preferences={preferences} onChange={handlePreferencesChange} />
            </h1>
          </header>
          <p className="text-muted-foreground">
            No observations yet. Data will appear after the first scrape runs.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 sm:p-8 text-foreground overflow-x-hidden">
      <div className="w-fit max-w-full mx-auto">
        <header className="mb-6 sm:mb-8">
          <h1 className="flex items-center gap-3 text-3xl sm:text-4xl font-bold text-cyan-500">
            <img src="/favicon.svg" alt="" className="h-8 w-8 sm:h-10 sm:w-10" />
            Surf Pulse
            <PreferencesDropdown preferences={preferences} onChange={handlePreferencesChange} />
          </h1>
        </header>

        <div className="-mx-4 sm:mx-0 space-y-6 sm:space-y-8">
          {stationData.map(({ station, observations }) => (
            <ObservationsTable
              key={stationKey(station)}
              station={station}
              observations={observations}
              preferences={preferences}
              timezone={timezone}
            />
          ))}
        </div>
      </div>
    </main>
  );
}
