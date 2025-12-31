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
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Badge } from "./ui/badge";

type Column = {
  key: string;
  label: (prefs: UserPreferences) => string;
  getValue: (obs: Observation, prefs: UserPreferences) => string | number | null;
  hasData: (obs: Observation) => boolean;
  isNumeric?: boolean;
};

const COLUMNS: Column[] = [
  {
    key: "time",
    label: () => "Time",
    getValue: () => null, // Handled specially with LocalTime component
    hasData: () => true,
  },
  // Wind
  {
    key: "windSpeed",
    label: (prefs) => `Wind (${WIND_SPEED_LABELS[prefs.windSpeed]})`,
    getValue: (obs, prefs) => convertWindSpeed(obs.windSpeedKmh, prefs.windSpeed),
    hasData: (obs) => obs.windSpeedKmh !== null,
    isNumeric: true,
  },
  {
    key: "windGust",
    label: (prefs) => `Gust (${WIND_SPEED_LABELS[prefs.windSpeed]})`,
    getValue: (obs, prefs) => convertWindSpeed(obs.windGustKmh, prefs.windSpeed),
    hasData: (obs) => obs.windGustKmh !== null,
    isNumeric: true,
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
    isNumeric: true,
  },
  {
    key: "maxWaveHeight",
    label: (prefs) => `Max Wave Ht (${WAVE_HEIGHT_LABELS[prefs.waveHeight]})`,
    getValue: (obs, prefs) => convertWaveHeight(obs.maxWaveHeightM, prefs.waveHeight),
    hasData: (obs) => obs.maxWaveHeightM !== null,
    isNumeric: true,
  },
  // Waves - Period
  {
    key: "sigWavePeriod",
    label: () => "Sig Period (s)",
    getValue: (obs) => obs.sigWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.sigWavePeriodS !== null,
    isNumeric: true,
  },
  {
    key: "peakWavePeriod",
    label: () => "Peak Period (s)",
    getValue: (obs) => obs.peakWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.peakWavePeriodS !== null,
    isNumeric: true,
  },
  {
    key: "meanWavePeriod",
    label: () => "Mean Period (s)",
    getValue: (obs) => obs.meanWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.meanWavePeriodS !== null,
    isNumeric: true,
  },
  {
    key: "maxWavePeriod",
    label: () => "Max Period (s)",
    getValue: (obs) => obs.maxWavePeriodS?.toFixed(1) ?? null,
    hasData: (obs) => obs.maxWavePeriodS !== null,
    isNumeric: true,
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
    isNumeric: true,
  },
  // Temperature
  {
    key: "airTemp",
    label: (prefs) => `Air (${TEMPERATURE_LABELS[prefs.temperature]})`,
    getValue: (obs, prefs) =>
      convertTemperature(obs.airTempC, prefs.temperature)?.toFixed(1) ?? null,
    hasData: (obs) => obs.airTempC !== null,
    isNumeric: true,
  },
  {
    key: "seaTemp",
    label: (prefs) => `Sea (${TEMPERATURE_LABELS[prefs.temperature]})`,
    getValue: (obs, prefs) =>
      convertTemperature(obs.seaTempC, prefs.temperature)?.toFixed(1) ?? null,
    hasData: (obs) => obs.seaTempC !== null,
    isNumeric: true,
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
  timezone: string;
};

export function ObservationsTable({ station, observations, preferences, timezone }: Props) {
  const visibleColumns = getVisibleColumns(observations);
  const rawName = station.stationName ?? station.stationId;
  const displayName = rawName === rawName.toUpperCase() ? toTitleCase(rawName) : rawName;

  return (
    <Card className="py-0 gap-0">
      <CardHeader className="border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <CardTitle className="text-lg">
            {displayName}
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {station.stationId} · {formatSource(station.source)}
            </span>
          </CardTitle>
          <Badge variant="outline">{station.stationType === "buoy" ? "Buoy" : "Land"}</Badge>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {visibleColumns.map((col) => (
                <TableHead
                  key={col.key}
                  className={`text-muted-foreground px-4 ${col.isNumeric ? "text-right" : ""}`}
                >
                  {col.label(preferences)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {observations.map((obs, i) => (
              <TableRow
                key={obs.timestamp}
                className={i === 0 ? "bg-primary/10 hover:bg-primary/15" : ""}
              >
                {visibleColumns.map((col) => (
                  <TableCell
                    key={col.key}
                    className={`px-4 ${col.key === "time" ? "font-mono text-muted-foreground" : ""} ${col.isNumeric ? "text-right tabular-nums" : ""}`}
                  >
                    {col.key === "time"
                      ? formatTime(obs.timestamp, timezone)
                      : (col.getValue(obs, preferences) ?? "—")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
