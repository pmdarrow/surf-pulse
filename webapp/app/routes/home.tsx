import { drizzle } from "drizzle-orm/d1";
import { desc, gte } from "drizzle-orm";
import { observations, type Observation } from "../../db/schema";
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

// Unit conversion helpers
function kmhToKnots(val: number | null): number | null {
  return val !== null ? Math.round((val / 1.852) * 10) / 10 : null;
}

function mToFeet(val: number | null): number | null {
  return val !== null ? Math.round((val / 0.3048) * 10) / 10 : null;
}

const CARDINAL_DIRECTIONS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

function degToCardinal(degrees: number | null): string | null {
  if (degrees === null) return null;
  degrees = degrees % 360;
  const index = Math.floor((degrees + 11.25) / 22.5) % 16;
  return CARDINAL_DIRECTIONS[index];
}

function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function toTitleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatSource(source: string): string {
  const sourceNames: Record<string, string> = {
    environment_canada: "Environment Canada",
    smart_atlantic: "Smart Atlantic",
    luna_ocean: "Luna Ocean",
  };
  return sourceNames[source] ?? source.replace(/_/g, " ");
}

function formatDir(degrees: number | null): string {
  if (degrees === null) return "—";
  return `${degToCardinal(degrees)} (${Math.round(degrees)}°)`;
}

// Column definitions
type Column = {
  key: string;
  label: string;
  getValue: (obs: Observation) => string | number | null;
  hasData: (obs: Observation) => boolean;
};

const COLUMNS: Column[] = [
  {
    key: "time",
    label: "Time",
    getValue: (obs) => formatTime(obs.timestamp),
    hasData: () => true,
  },
  // Wind
  {
    key: "windSpeed",
    label: "Wind (kts)",
    getValue: (obs) => kmhToKnots(obs.windSpeedKmh),
    hasData: (obs) => obs.windSpeedKmh !== null,
  },
  {
    key: "windGust",
    label: "Gust (kts)",
    getValue: (obs) => kmhToKnots(obs.windGustKmh),
    hasData: (obs) => obs.windGustKmh !== null,
  },
  {
    key: "windDir",
    label: "Wind Dir",
    getValue: (obs) => formatDir(obs.windDirDeg),
    hasData: (obs) => obs.windDirDeg !== null,
  },
  // Waves - Height
  {
    key: "sigWaveHeight",
    label: "Sig Wave Ht (ft)",
    getValue: (obs) => mToFeet(obs.sigWaveHeightM),
    hasData: (obs) => obs.sigWaveHeightM !== null,
  },
  {
    key: "maxWaveHeight",
    label: "Max Wave Ht (ft)",
    getValue: (obs) => mToFeet(obs.maxWaveHeightM),
    hasData: (obs) => obs.maxWaveHeightM !== null,
  },
  // Waves - Period
  {
    key: "sigWavePeriod",
    label: "Sig Period (s)",
    getValue: (obs) => obs.sigWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.sigWavePeriodS !== null,
  },
  {
    key: "peakWavePeriod",
    label: "Peak Period (s)",
    getValue: (obs) => obs.peakWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.peakWavePeriodS !== null,
  },
  {
    key: "meanWavePeriod",
    label: "Mean Period (s)",
    getValue: (obs) => obs.meanWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.meanWavePeriodS !== null,
  },
  {
    key: "maxWavePeriod",
    label: "Max Period (s)",
    getValue: (obs) => obs.maxWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.maxWavePeriodS !== null,
  },
  // Waves - Direction
  {
    key: "waveDir",
    label: "Wave Dir",
    getValue: (obs) => formatDir(obs.waveDirDeg),
    hasData: (obs) => obs.waveDirDeg !== null,
  },
  {
    key: "waveSpread",
    label: "Wave Spread (°)",
    getValue: (obs) => obs.waveSpreadDeg?.toFixed(0) ?? null,
    hasData: (obs) => obs.waveSpreadDeg !== null,
  },
  // Temperature
  {
    key: "airTemp",
    label: "Air (°C)",
    getValue: (obs) => obs.airTempC?.toFixed(1) ?? null,
    hasData: (obs) => obs.airTempC !== null,
  },
  {
    key: "seaTemp",
    label: "Sea (°C)",
    getValue: (obs) => obs.seaTempC?.toFixed(1) ?? null,
    hasData: (obs) => obs.seaTempC !== null,
  },
];

function getVisibleColumns(observations: Observation[]): Column[] {
  return COLUMNS.filter((col) => observations.some((obs) => col.hasData(obs)));
}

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
  const stationOrder = [
    "environment_canada:44258", // Halifax Harbour
    "smart_atlantic:smb_halifax", // Herring Cove
    "luna_ocean:SPOT-31011C", // Wine Harbour
    "environment_canada:AOS", // Osborne Head
    "environment_canada:44150",
    "environment_canada:44137",
    "environment_canada:44139",
  ];
  stationData.sort((a, b) => {
    const aIndex = stationOrder.indexOf(a.key);
    const bIndex = stationOrder.indexOf(b.key);
    // Unknown stations go to the end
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
        {stationData.map((station) => {
          const visibleColumns = getVisibleColumns(station.observations);

          return (
            <section key={station.key} className="overflow-hidden rounded-lg bg-slate-800">
              <header className="border-b border-slate-700 bg-slate-800/80 px-4 py-3">
                <h2 className="text-xl font-semibold text-slate-100">
                  {station.stationName}
                  <span className="ml-2 text-sm font-normal text-slate-400">
                    {station.stationId} · {formatSource(station.source)}
                  </span>
                </h2>
              </header>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-700 bg-slate-800/50 text-left text-slate-400">
                      {visibleColumns.map((col) => (
                        <th key={col.key} className="px-4 py-2 font-medium">
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {station.observations.map((obs, i) => (
                      <tr
                        key={obs.timestamp}
                        className={`border-b border-slate-700/50 ${
                          i === 0 ? "bg-cyan-900/20" : "hover:bg-slate-700/30"
                        }`}
                      >
                        {visibleColumns.map((col) => (
                          <td
                            key={col.key}
                            className={`px-4 py-2 ${
                              col.key === "time" ? "font-mono text-slate-300" : "text-slate-200"
                            }`}
                          >
                            {col.getValue(obs) ?? "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
