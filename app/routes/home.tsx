import { useState, useSyncExternalStore } from "react";
import { drizzle } from "drizzle-orm/d1";
import { and, desc, eq, or } from "drizzle-orm";
import { observations, stations, type Observation, type Station } from "@db/schema";
import { ObservationsTable } from "@/components/ObservationsTable";
import { PreferencesDropdown } from "@/components/PreferencesDropdown";
import { parsePreferences, setPreferences, type UserPreferences } from "@/lib/preferences";
import { mergeWithExpectedSlots, type ObservationSlot } from "@/lib/time-slots";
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
  { source: "luna_ocean", stationId: "SPOT-1285" }, // Cross Island
  { source: "environment_canada", stationId: "CAOS" }, // Osborne Head
  { source: "environment_canada", stationId: "CXLB" }, // Lunenburg
  { source: "environment_canada", stationId: "CWWE" }, // Western Head
  { source: "environment_canada", stationId: "CESB" }, // Shelburne Sandy Point
  { source: "environment_canada", stationId: "CACP" }, // Baccaro Point
  { source: "environment_canada", stationId: "CYQI" }, // Yarmouth
  { source: "environment_canada", stationId: "CWVU" }, // Brier Island
  { source: "environment_canada", stationId: "CWBV" }, // Beaver Island
  { source: "environment_canada", stationId: "CWRN" }, // Hart Island
  { source: "environment_canada", stationId: "CAUU" }, // Louisbourg
  { source: "environment_canada", stationId: "CYQY" }, // Sydney Airport
  { source: "environment_canada", stationId: "CXIB" }, // Ingonish Beach
  { source: "environment_canada", stationId: "CWEF" }, // St. Paul Island
  { source: "environment_canada", stationId: "CAHK" }, // Halifax Kootenay
  { source: "ndbc", stationId: "44011" }, // Georges Bank
  { source: "ndbc", stationId: "44027" }, // Jonesport
  { source: "ndbc", stationId: "44037" }, // Jordan Basin
  { source: "ndbc", stationId: "44034" }, // Eastern Maine Shelf
  { source: "environment_canada", stationId: "44150" },
  { source: "environment_canada", stationId: "44137" },
  { source: "environment_canada", stationId: "44139" },
  { source: "environment_canada", stationId: "4400488" }, // East Chedabucto Bay
  { source: "environment_canada", stationId: "4400489" }, // West Chedabucto Bay
];

const stationKey = (s: { source: string; stationId: string }) => `${s.source}:${s.stationId}`;

const OBSERVATIONS_PER_STATION = 12;

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const preferences = parsePreferences(request.headers.get("Cookie"));
  const now = new Date();

  // Build filter for stations query
  const stationFilters = STATION_ORDER.map((s) =>
    and(eq(stations.source, s.source), eq(stations.stationId, s.stationId))
  );

  // Fetch stations first, then observations per station in parallel
  const displayStations = await db
    .select()
    .from(stations)
    .where(or(...stationFilters));

  // Create a map for quick lookup
  const stationMap = new Map<string, Station>();
  for (const station of displayStations) {
    stationMap.set(stationKey(station), station);
  }

  // Fetch last N observations per station in parallel
  const observationResults = await Promise.all(
    STATION_ORDER.map(async (s) => {
      const obs = await db
        .select()
        .from(observations)
        .where(and(eq(observations.source, s.source), eq(observations.stationId, s.stationId)))
        .orderBy(desc(observations.timestamp))
        .limit(OBSERVATIONS_PER_STATION);
      return { key: stationKey(s), observations: obs };
    })
  );

  // Group observations by station
  const observationsByStation = new Map<string, Observation[]>();
  for (const { key, observations: obs } of observationResults) {
    observationsByStation.set(key, obs);
  }

  // Build station data in the defined order, merging with expected slots
  const stationData = STATION_ORDER.map((s) => {
    const key = stationKey(s);
    const station: Station = stationMap.get(key) ?? {
      stationId: s.stationId,
      source: s.source,
      stationName: null,
      stationType: "buoy",
      latitude: null,
      longitude: null,
      isActive: null,
      webUrl: null,
      reportingMinutes: null,
      reportingIntervalMinutes: null,
      reportingIntervalDetectedAt: null,
      availableFields: null,
      availableFieldsDetectedAt: null,
      latestObservationAt: null,
      createdAt: "",
      updatedAt: "",
    };
    const obs = observationsByStation.get(key) ?? [];

    // Merge observations with expected time slots (limited to OBSERVATIONS_PER_STATION)
    const slots = mergeWithExpectedSlots(
      obs,
      station,
      now,
      station.latestObservationAt,
      OBSERVATIONS_PER_STATION
    );

    return {
      station,
      observations: obs,
      slots,
    };
  }) as {
    station: Station;
    observations: Observation[];
    slots: ObservationSlot[];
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

  // Use the client's timezone from cookie (set in root.tsx on first load).
  // Falls back to UTC on the very first visit before the cookie is set.
  const tzCookie = request.headers.get("Cookie")?.match(/tz=([^;]+)/)?.[1];
  const timezone = tzCookie || "UTC";

  return { stationData, preferences, timezone, currentTime: now.toISOString() };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const {
    stationData,
    preferences: initialPreferences,
    timezone: serverTimezone,
    currentTime,
  } = loaderData;
  const [preferences, setPrefs] = useState<UserPreferences>(initialPreferences);

  // Use the browser's timezone on the client, falling back to the server-provided
  // timezone (from cookie or UTC) during SSR. This avoids depending on the Cloudflare
  // PoP timezone, which varies by edge location.
  const subscribe = () => () => {};
  const getSnapshot = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const getServerSnapshot = () => serverTimezone;
  const timezone = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const handlePreferencesChange = (newPreferences: UserPreferences) => {
    setPrefs(newPreferences);
    setPreferences(newPreferences); // Save to cookie
  };

  if (stationData.length === 0) {
    return (
      <main className="min-h-screen bg-background px-4 py-6 sm:p-8 text-foreground overflow-x-hidden">
        <div className="w-fit max-w-full mx-auto">
          <header className="mb-6 sm:mb-8">
            <h1 className="flex items-center gap-3 text-3xl sm:text-4xl font-bold text-primary">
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
          <h1 className="flex items-center gap-3 text-3xl sm:text-4xl font-bold text-primary">
            <img src="/favicon.svg" alt="" className="h-8 w-8 sm:h-10 sm:w-10" />
            Surf Pulse
            <PreferencesDropdown preferences={preferences} onChange={handlePreferencesChange} />
          </h1>
        </header>

        <div className="-mx-4 sm:mx-0 space-y-6 sm:space-y-8">
          {stationData.map(({ station, slots }) => (
            <ObservationsTable
              key={stationKey(station)}
              station={station}
              slots={slots}
              preferences={preferences}
              timezone={timezone}
              currentTime={currentTime}
              recentWindowSize={OBSERVATIONS_PER_STATION}
            />
          ))}
        </div>
      </div>
    </main>
  );
}
