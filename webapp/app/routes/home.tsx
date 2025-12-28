import { drizzle } from "drizzle-orm/d1";
import { desc, gte } from "drizzle-orm";
import { observations, type Observation } from "../../db/schema";
import { toTitleCase } from "../../lib/formatting";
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

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);

  // Get observations from the last 8 hours
  const eightHoursAgo = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();

  const recentObservations = await db
    .select()
    .from(observations)
    .where(gte(observations.timestamp, eightHoursAgo))
    .orderBy(desc(observations.timestamp));

  // Group by station
  const stationMap = new Map<string, Observation[]>();
  for (const obs of recentObservations) {
    const key = `${obs.source}:${obs.stationId}`;
    if (!stationMap.has(key)) {
      stationMap.set(key, []);
    }
    stationMap.get(key)!.push(obs);
  }

  // Convert to array for serialization
  const stationData = Array.from(stationMap.entries()).map(([key, obs]) => {
    const rawName = obs[0]?.stationName ?? obs[0]?.stationId ?? key;
    // Convert ALL CAPS names to Title Case
    const stationName = rawName === rawName.toUpperCase() ? toTitleCase(rawName) : rawName;
    return {
      key,
      stationId: obs[0]?.stationId ?? "",
      stationName,
      source: obs[0]?.source ?? "",
      observations: obs,
    };
  });

  // Sort in preferred order
  stationData.sort((a, b) => {
    const aIndex = STATION_ORDER.indexOf(a.key);
    const bIndex = STATION_ORDER.indexOf(b.key);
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
        {stationData.map((station) => (
          <ObservationsTable key={station.key} station={station} />
        ))}
      </div>
    </main>
  );
}
