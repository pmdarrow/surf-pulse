import type { Observation } from "@db/schema";
import type { ObservationSlot } from "@/lib/time-slots";
import {
  convertWindSpeed,
  convertWaveHeight,
  convertTemperature,
  formatTime,
  formatCompactElapsedTime,
  degToCardinal,
  formatSource,
  toTitleCase,
  getStationUrl,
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
  subLabel: string;
  unit?: string | ((prefs: UserPreferences) => string);
  getValue: (obs: Observation, prefs: UserPreferences) => string | number | null;
  hasData: (obs: Observation) => boolean;
  isNumeric?: boolean;
  isDirection?: boolean;
};

type ColumnGroup = {
  key: string;
  label: (prefs: UserPreferences) => string;
  columns: Column[];
  boldFirstColumn?: boolean;
};

const COLUMN_GROUPS: ColumnGroup[] = [
  {
    key: "time",
    label: () => "Time",
    columns: [
      {
        key: "time",
        subLabel: "",
        getValue: () => null, // Handled specially
        hasData: () => true,
      },
    ],
  },
  {
    key: "wind",
    label: () => "Wind",
    columns: [
      {
        key: "windSpeed",
        subLabel: "Spd",
        unit: (prefs) => WIND_SPEED_LABELS[prefs.windSpeed],
        getValue: (obs, prefs) =>
          convertWindSpeed(obs.windSpeedKmh, prefs.windSpeed)?.toFixed(1) ?? null,
        hasData: (obs) => obs.windSpeedKmh !== null,
        isNumeric: true,
      },
      {
        key: "windGust",
        subLabel: "Gust",
        unit: (prefs) => WIND_SPEED_LABELS[prefs.windSpeed],
        getValue: (obs, prefs) =>
          convertWindSpeed(obs.windGustKmh, prefs.windSpeed)?.toFixed(1) ?? null,
        hasData: (obs) => obs.windGustKmh !== null,
        isNumeric: true,
      },
      {
        key: "windDir",
        subLabel: "Dir",
        getValue: (obs) => obs.windDirDeg,
        hasData: (obs) => obs.windDirDeg !== null,
        isDirection: true,
      },
    ],
  },
  {
    key: "waves",
    label: () => "Waves",
    boldFirstColumn: true,
    columns: [
      {
        key: "sigWaveHeight",
        subLabel: "Sig",
        unit: (prefs) => WAVE_HEIGHT_LABELS[prefs.waveHeight],
        getValue: (obs, prefs) =>
          convertWaveHeight(obs.sigWaveHeightM, prefs.waveHeight)?.toFixed(1) ?? null,
        hasData: (obs) => obs.sigWaveHeightM !== null,
        isNumeric: true,
      },
      {
        key: "maxWaveHeight",
        subLabel: "Max",
        unit: (prefs) => WAVE_HEIGHT_LABELS[prefs.waveHeight],
        getValue: (obs, prefs) =>
          convertWaveHeight(obs.maxWaveHeightM, prefs.waveHeight)?.toFixed(1) ?? null,
        hasData: (obs) => obs.maxWaveHeightM !== null,
        isNumeric: true,
      },
      {
        key: "waveDir",
        subLabel: "Dir",
        getValue: (obs) => obs.waveDirDeg,
        hasData: (obs) => obs.waveDirDeg !== null,
        isDirection: true,
      },
    ],
  },
  {
    key: "period",
    label: () => "Period",
    boldFirstColumn: true,
    columns: [
      {
        key: "sigWavePeriod",
        subLabel: "Sig",
        unit: "s",
        getValue: (obs) => obs.sigWavePeriodS?.toFixed(1) ?? null,
        hasData: (obs) => obs.sigWavePeriodS !== null,
        isNumeric: true,
      },
      {
        key: "meanWavePeriod",
        subLabel: "Mean",
        unit: "s",
        getValue: (obs) => obs.meanWavePeriodS?.toFixed(1) ?? null,
        hasData: (obs) => obs.meanWavePeriodS !== null,
        isNumeric: true,
      },
      {
        key: "peakWavePeriod",
        subLabel: "Peak",
        unit: "s",
        getValue: (obs) => obs.peakWavePeriodS?.toFixed(1) ?? null,
        hasData: (obs) => obs.peakWavePeriodS !== null,
        isNumeric: true,
      },
      {
        key: "maxWavePeriod",
        subLabel: "Max",
        unit: "s",
        getValue: (obs) => obs.maxWavePeriodS?.toFixed(1) ?? null,
        hasData: (obs) => obs.maxWavePeriodS !== null,
        isNumeric: true,
      },
    ],
  },
  {
    key: "temperature",
    label: () => "Temp",
    columns: [
      {
        key: "airTemp",
        subLabel: "Air",
        unit: (prefs) => TEMPERATURE_LABELS[prefs.temperature],
        getValue: (obs, prefs) =>
          convertTemperature(obs.airTempC, prefs.temperature)?.toFixed(1) ?? null,
        hasData: (obs) => obs.airTempC !== null,
        isNumeric: true,
      },
      {
        key: "seaTemp",
        subLabel: "Sea",
        unit: (prefs) => TEMPERATURE_LABELS[prefs.temperature],
        getValue: (obs, prefs) =>
          convertTemperature(obs.seaTempC, prefs.temperature)?.toFixed(1) ?? null,
        hasData: (obs) => obs.seaTempC !== null,
        isNumeric: true,
      },
    ],
  },
];

type VisibleGroup = {
  key: string;
  label: (prefs: UserPreferences) => string;
  columns: Column[];
  boldFirstColumn?: boolean;
};

function getVisibleGroups(observations: Observation[]): VisibleGroup[] {
  return COLUMN_GROUPS.map((group) => ({
    ...group,
    columns: group.columns.filter((col) => observations.some((obs) => col.hasData(obs))),
  })).filter((group) => group.columns.length > 0);
}

// Map from availableFields (DB field names) to column keys used in COLUMN_GROUPS
const FIELD_TO_COLUMN_KEY: Record<string, string> = {
  windSpeedKmh: "windSpeed",
  windGustKmh: "windGust",
  windDirDeg: "windDir",
  sigWaveHeightM: "sigWaveHeight",
  maxWaveHeightM: "maxWaveHeight",
  sigWavePeriodS: "sigWavePeriod",
  peakWavePeriodS: "peakWavePeriod",
  meanWavePeriodS: "meanWavePeriod",
  maxWavePeriodS: "maxWavePeriod",
  waveDirDeg: "waveDir",
  airTempC: "airTemp",
  seaTempC: "seaTemp",
};

function getVisibleGroupsFromAvailableFields(availableFieldsJson: string): VisibleGroup[] {
  let availableFields: string[];
  try {
    availableFields = JSON.parse(availableFieldsJson);
  } catch {
    return [];
  }

  // Convert DB field names to column keys
  const columnKeys = new Set(availableFields.map((f) => FIELD_TO_COLUMN_KEY[f]).filter(Boolean));

  // Always include time
  columnKeys.add("time");

  return COLUMN_GROUPS.map((group) => ({
    ...group,
    columns: group.columns.filter((col) => columnKeys.has(col.key)),
  })).filter((group) => group.columns.length > 0);
}

type Station = {
  stationId: string;
  stationName: string | null;
  displayName: string | null;
  source: string;
  stationType: "buoy" | "land";
  latitude: number | null;
  longitude: number | null;
  availableFields: string | null;
  latestObservationAt: string | null;
  webUrl: string | null;
};

type Props = {
  station: Station;
  slots: ObservationSlot[];
  preferences: UserPreferences;
  timezone: string;
  currentTime: string;
  recentWindowSize: number;
};

export function ObservationsTable({
  station,
  slots,
  preferences,
  timezone,
  currentTime,
  recentWindowSize,
}: Props) {
  // Extract observations from slots for column visibility calculation
  const observations = slots
    .filter((s): s is { type: "observation"; observation: Observation } => s.type === "observation")
    .map((s) => s.observation);

  // Get visible groups based on observations
  let visibleGroups = getVisibleGroups(observations);

  // If no observations, use availableFields from station metadata
  if (visibleGroups.length === 0 && (slots.length > 0 || observations.length === 0)) {
    if (station.availableFields) {
      // Use the station's known available fields
      visibleGroups = getVisibleGroupsFromAvailableFields(station.availableFields);
    } else {
      // Fallback to defaults based on station type (if availableFields not yet detected)
      if (station.stationType === "buoy") {
        visibleGroups = COLUMN_GROUPS.map((group) => ({
          ...group,
          columns:
            group.key === "time"
              ? group.columns
              : group.key === "wind"
                ? group.columns.filter((c) => c.key === "windSpeed" || c.key === "windDir")
                : group.key === "waves"
                  ? group.columns.filter((c) => c.key === "sigWaveHeight" || c.key === "waveDir")
                  : group.key === "period"
                    ? group.columns.filter((c) => c.key === "peakWavePeriod")
                    : group.key === "temperature"
                      ? group.columns.filter((c) => c.key === "seaTemp")
                      : [],
        })).filter((group) => group.columns.length > 0);
      } else {
        visibleGroups = COLUMN_GROUPS.map((group) => ({
          ...group,
          columns:
            group.key === "time"
              ? group.columns
              : group.key === "wind"
                ? group.columns.filter((c) => c.key === "windSpeed" || c.key === "windGust")
                : group.key === "temperature"
                  ? group.columns.filter((c) => c.key === "airTemp")
                  : [],
        })).filter((group) => group.columns.length > 0);
      }
    }
  }
  const rawName = station.stationName ?? station.stationId;
  const withoutBuoy = rawName
    .replace(/\bbuoy\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const displayName =
    station.displayName?.trim() ||
    (withoutBuoy === withoutBuoy.toUpperCase() ? toTitleCase(withoutBuoy) : withoutBuoy);

  // Flatten columns for rendering rows, tracking group boundaries
  const allColumns = visibleGroups.flatMap((g) => g.columns);
  const groupStartKeys = new Set(visibleGroups.slice(1).map((g) => g.columns[0]?.key));
  const boldColumnKeys = new Set(
    visibleGroups.filter((g) => g.boldFirstColumn).map((g) => g.columns[0]?.key)
  );
  const hasNoRecentObservations =
    slots.length === 0 ||
    (slots.length >= recentWindowSize && slots.every((slot) => slot.type === "missing"));
  const lastObservationAge = station.latestObservationAt
    ? formatCompactElapsedTime(station.latestObservationAt, currentTime)
    : null;

  return (
    <Card className="py-0 gap-0 w-full sm:w-fit sm:max-w-full rounded-none sm:rounded-xl border-x-0 sm:border-x overflow-hidden">
      <CardHeader className="border-b border-border px-4 py-3">
        <div className="flex items-center gap-x-3 min-w-0">
          <CardTitle className="text-lg truncate">{displayName}</CardTitle>
          <Badge variant="outline" className="shrink-0">
            {station.stationType === "buoy" ? "Buoy" : "Land"}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {(() => {
            const url = station.webUrl ?? getStationUrl(station.source, station.stationId);
            return url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {station.stationId}
              </a>
            ) : (
              station.stationId
            );
          })()}{" "}
          · {formatSource(station.source)}
        </p>
      </CardHeader>

      <CardContent className="p-0 overflow-x-auto">
        {hasNoRecentObservations ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            This station may be offline.
            {lastObservationAge ? (
              <>
                {" Last observation was "}
                <code>{lastObservationAge}</code>
                {" ago."}
              </>
            ) : (
              " No observations found."
            )}
          </p>
        ) : (
          <Table>
            <TableHeader>
              {/* Super headers row */}
              <TableRow className="hover:bg-transparent border-b-0">
                {visibleGroups.map((group, groupIdx) => (
                  <TableHead
                    key={group.key}
                    colSpan={group.columns.length}
                    className={`text-muted-foreground px-4 text-center font-medium border-b-0 pb-0 ${
                      groupIdx > 0 ? "border-l border-border" : ""
                    }`}
                  >
                    {group.label(preferences)}
                  </TableHead>
                ))}
              </TableRow>
              {/* Sub headers row */}
              <TableRow className="hover:bg-transparent">
                {visibleGroups.map((group, groupIdx) =>
                  group.columns.map((col, colIdx) => {
                    const unit = typeof col.unit === "function" ? col.unit(preferences) : col.unit;
                    const alignClass =
                      col.key === "time"
                        ? "items-start"
                        : col.isNumeric
                          ? "items-end"
                          : "items-start";
                    return (
                      <TableHead
                        key={col.key}
                        className={`text-muted-foreground/70 text-xs px-4 pt-0 ${
                          groupIdx > 0 && colIdx === 0 ? "border-l border-border" : ""
                        }`}
                      >
                        <div className={`flex flex-col ${alignClass}`}>
                          <span>{col.subLabel}</span>
                          {unit && (
                            <span className="text-[10px] text-muted-foreground/50">({unit})</span>
                          )}
                        </div>
                      </TableHead>
                    );
                  })
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {slots.map((slot, i) => {
                const isMissing = slot.type === "missing";
                const timestamp =
                  slot.type === "observation" ? slot.observation.timestamp : slot.expectedTimestamp;

                return (
                  <TableRow
                    key={timestamp}
                    className={`h-10 ${
                      isMissing
                        ? "bg-amber-50/50"
                        : i % 2 === 0
                          ? "bg-accent/50 hover:bg-accent/70"
                          : ""
                    }`}
                  >
                    {allColumns.map((col) => {
                      // For missing slots, only show the time
                      if (isMissing) {
                        return (
                          <TableCell
                            key={col.key}
                            className={`px-4 ${
                              col.key === "time"
                                ? "text-left font-mono text-muted-foreground/50"
                                : "text-center text-muted-foreground/30"
                            } ${groupStartKeys.has(col.key) ? "border-l border-border" : ""}`}
                          >
                            {col.key === "time" ? formatTime(timestamp, timezone) : "—"}
                          </TableCell>
                        );
                      }

                      // Normal observation
                      const obs = slot.observation;
                      const value = col.getValue(obs, preferences);
                      return (
                        <TableCell
                          key={col.key}
                          className={`px-4 ${
                            col.key === "time"
                              ? "text-left font-mono text-muted-foreground"
                              : col.isNumeric
                                ? "text-right tabular-nums"
                                : col.isDirection
                                  ? "text-center"
                                  : "text-left"
                          } ${boldColumnKeys.has(col.key) ? "font-semibold" : ""} ${groupStartKeys.has(col.key) ? "border-l border-border" : ""}`}
                        >
                          {col.key === "time" ? (
                            formatTime(obs.timestamp, timezone)
                          ) : col.isDirection && typeof value === "number" ? (
                            <div className="flex flex-col items-start leading-tight">
                              <span className="text-xs">{degToCardinal(value)}</span>
                              <span className="text-[10px] text-muted-foreground">
                                {Math.round(value)}°
                              </span>
                            </div>
                          ) : (
                            (value ?? "—")
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
