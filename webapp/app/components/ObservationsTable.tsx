import type { Observation } from "../../db/schema";
import {
  kmhToKnots,
  mToFeet,
  formatTime,
  formatDir,
  formatSource,
  toTitleCase,
} from "../../lib/formatting";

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

type Station = {
  stationId: string;
  stationName: string | null;
  source: string;
  stationType: "buoy" | "land";
  latitude: number | null;
  longitude: number | null;
};

type Props = {
  station: Station;
  observations: Observation[];
};

export function ObservationsTable({ station, observations }: Props) {
  const visibleColumns = getVisibleColumns(observations);
  const rawName = station.stationName ?? station.stationId;
  const displayName = rawName === rawName.toUpperCase() ? toTitleCase(rawName) : rawName;

  return (
    <section className="overflow-hidden rounded-lg bg-slate-800">
      <header className="border-b border-slate-700 bg-slate-800/80 px-4 py-3">
        <h2 className="text-xl font-semibold text-slate-100">
          {displayName}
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
            {observations.map((obs, i) => (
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
}
