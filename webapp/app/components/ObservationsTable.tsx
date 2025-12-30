import type { Observation } from "@db/schema";
import {
  convertWindSpeed,
  convertWaveHeight,
  convertTemperature,
  formatTime,
  formatDir,
  formatSource,
  toTitleCase,
} from "@/lib/formatting";
import {
  WIND_SPEED_LABELS,
  WAVE_HEIGHT_LABELS,
  TEMPERATURE_LABELS,
  type UserPreferences,
} from "@/lib/preferences";

type Column = {
  key: string;
  label: (prefs: UserPreferences) => string;
  getValue: (obs: Observation, prefs: UserPreferences) => string | number | null;
  hasData: (obs: Observation) => boolean;
};

const COLUMNS: Column[] = [
  {
    key: "time",
    label: () => "Time",
    getValue: (obs) => formatTime(obs.timestamp),
    hasData: () => true,
  },
  // Wind
  {
    key: "windSpeed",
    label: (prefs) => `Wind (${WIND_SPEED_LABELS[prefs.windSpeed]})`,
    getValue: (obs, prefs) => convertWindSpeed(obs.windSpeedKmh, prefs.windSpeed),
    hasData: (obs) => obs.windSpeedKmh !== null,
  },
  {
    key: "windGust",
    label: (prefs) => `Gust (${WIND_SPEED_LABELS[prefs.windSpeed]})`,
    getValue: (obs, prefs) => convertWindSpeed(obs.windGustKmh, prefs.windSpeed),
    hasData: (obs) => obs.windGustKmh !== null,
  },
  {
    key: "windDir",
    label: () => "Wind Dir",
    getValue: (obs) => formatDir(obs.windDirDeg),
    hasData: (obs) => obs.windDirDeg !== null,
  },
  // Waves - Height
  {
    key: "sigWaveHeight",
    label: (prefs) => `Sig Wave Ht (${WAVE_HEIGHT_LABELS[prefs.waveHeight]})`,
    getValue: (obs, prefs) => convertWaveHeight(obs.sigWaveHeightM, prefs.waveHeight),
    hasData: (obs) => obs.sigWaveHeightM !== null,
  },
  {
    key: "maxWaveHeight",
    label: (prefs) => `Max Wave Ht (${WAVE_HEIGHT_LABELS[prefs.waveHeight]})`,
    getValue: (obs, prefs) => convertWaveHeight(obs.maxWaveHeightM, prefs.waveHeight),
    hasData: (obs) => obs.maxWaveHeightM !== null,
  },
  // Waves - Period
  {
    key: "sigWavePeriod",
    label: () => "Sig Period (s)",
    getValue: (obs) => obs.sigWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.sigWavePeriodS !== null,
  },
  {
    key: "peakWavePeriod",
    label: () => "Peak Period (s)",
    getValue: (obs) => obs.peakWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.peakWavePeriodS !== null,
  },
  {
    key: "meanWavePeriod",
    label: () => "Mean Period (s)",
    getValue: (obs) => obs.meanWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.meanWavePeriodS !== null,
  },
  {
    key: "maxWavePeriod",
    label: () => "Max Period (s)",
    getValue: (obs) => obs.maxWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.maxWavePeriodS !== null,
  },
  // Waves - Direction
  {
    key: "waveDir",
    label: () => "Wave Dir",
    getValue: (obs) => formatDir(obs.waveDirDeg),
    hasData: (obs) => obs.waveDirDeg !== null,
  },
  {
    key: "waveSpread",
    label: () => "Wave Spread (°)",
    getValue: (obs) => obs.waveSpreadDeg?.toFixed(0) ?? null,
    hasData: (obs) => obs.waveSpreadDeg !== null,
  },
  // Temperature
  {
    key: "airTemp",
    label: (prefs) => `Air (${TEMPERATURE_LABELS[prefs.temperature]})`,
    getValue: (obs, prefs) =>
      convertTemperature(obs.airTempC, prefs.temperature)?.toFixed(1) ?? null,
    hasData: (obs) => obs.airTempC !== null,
  },
  {
    key: "seaTemp",
    label: (prefs) => `Sea (${TEMPERATURE_LABELS[prefs.temperature]})`,
    getValue: (obs, prefs) =>
      convertTemperature(obs.seaTempC, prefs.temperature)?.toFixed(1) ?? null,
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
  preferences: UserPreferences;
};

export function ObservationsTable({ station, observations, preferences }: Props) {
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
                  {col.label(preferences)}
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
                    {col.getValue(obs, preferences) ?? "—"}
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
