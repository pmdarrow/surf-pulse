import { drizzle } from "drizzle-orm/d1";
import { desc, eq, gte } from "drizzle-orm";
import { observations, stations, type Observation } from "../../db/schema";
import { ObservationsTable } from "../components/ObservationsTable";
import type { Route } from "./+types/home";

export function meta() {
  return [
    { title: "Surf Pulse" },
    {
      name: "description",
      content: "Surf conditions tracker - aggregates wave and wind data for surf decisions",
    },
  ];
}

const STATION_ORDER = [
  "environment_canada:44258", // Halifax Harbour
  "smart_atlantic:smb_halifax", // Herring Cove
  "luna_ocean:SPOT-31011C", // Wine Harbour
  "environment_canada:AOS", // Osborne Head
  "environment_canada:44150",
  "environment_canada:44137",
  "environment_canada:44139",
];

const stationKey = (s: { source: string; stationId: string }) => `${s.source}:${s.stationId}`;

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);

  // Get all active stations
  const allStations = await db.select().from(stations).where(eq(stations.isActive, true));

  // Get observations from the last 8 hours
  const eightHoursAgo = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();

  const recentObservations = await db
    .select()
    .from(observations)
    .where(gte(observations.timestamp, eightHoursAgo))
    .orderBy(desc(observations.timestamp));

  // Group observations by station
  const observationsByStation = new Map<string, Observation[]>();
  for (const obs of recentObservations) {
    const key = `${obs.source}:${obs.stationId}`;
    if (!observationsByStation.has(key)) {
      observationsByStation.set(key, []);
    }
    observationsByStation.get(key)!.push(obs);
  }

  // Build station data, only including stations with recent observations
  const stationData = allStations
    .map((station) => ({
      station,
      observations: observationsByStation.get(stationKey(station)) ?? [],
    }))
    .filter((s) => s.observations.length > 0);

  // Sort in preferred order
  stationData.sort((a, b) => {
    const aIndex = STATION_ORDER.indexOf(stationKey(a.station));
    const bIndex = STATION_ORDER.indexOf(stationKey(b.station));
    return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
  });

  return { stationData };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { stationData } = loaderData;

  if (stationData.length === 0) {
    return (
      <main className="min-h-screen bg-slate-900 p-8 text-slate-100">
        <h1 className="mb-8 flex items-center gap-3 text-4xl font-bold text-cyan-400">
          <img src="/favicon.svg" alt="" className="h-10 w-10" />
          Surf Pulse
        </h1>
        <p className="text-slate-400">
          No observations yet. Data will appear after the first scrape runs.
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-900 p-8 text-slate-100">
      <h1 className="mb-8 flex items-center gap-3 text-4xl font-bold text-cyan-400">
        <img src="/favicon.svg" alt="" className="h-10 w-10" />
        Surf Pulse
      </h1>

      <div className="space-y-8">
        {stationData.map(({ station, observations }) => (
          <ObservationsTable
            key={stationKey(station)}
            station={station}
            observations={observations}
          />
        ))}
      </div>
    </main>
  );
}
