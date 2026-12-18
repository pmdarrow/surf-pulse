import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type UIEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { StationHistory } from "@/routes/station-history";
import {
  clockOptions,
  convertWaveHeight,
  convertWindSpeed,
  formatAxisHour,
  formatDir,
} from "@/lib/formatting";
import { TEMPERATURE_LABELS, type TemperatureUnit, type TimeFormat } from "@/lib/preferences";
import { missedReportTimes, type ReportingSchedule } from "@/lib/missed-reports";
import { historyRangeAt, type HistoryRange } from "@/lib/station-history-range";
import { observeHistoryScroll, traceHistoryScroll } from "./history-scroll-trace";
import {
  BLUE_PILL_FILL,
  WIND_PILL_FILL,
  heightUnit,
  HISTORY_COLORS,
  PERIOD_PILL_FILL,
  screenTo,
  windUnit,
} from "./scales";
import { SwellChevrons } from "./SwellChevrons";
import type { ChipUnits } from "./types";

const HOUR = 60 * 60 * 1000;
const HOUR_WIDTH = 28;
const PIXELS_PER_MS = HOUR_WIDTH / HOUR;
const DATE_PAGE_MS = 12 * HOUR;
const DATE_PAGE_WIDTH = DATE_PAGE_MS * PIXELS_PER_MS;
const MIN_TIMELINE_MS = 24 * HOUR;
const INITIAL_SCALE_MS = 24 * HOUR;
const SCALE_LOOKAHEAD_MS = 24 * HOUR;
const MIN_WIND_SCALE_KMH = 20 * 1.852; // 20 knots
const MIN_WAVE_SCALE_FEET = 8;
const MIN_WAVE_SCALE_METERS = MIN_WAVE_SCALE_FEET * 0.3048;
const MIN_TEMPERATURE_SCALE_C = 10;
// Temperatures are plotted above a floor so that readings below zero stay on the chart.
const TEMPERATURE_FLOOR_STEP_C = 5;
const MIN_PERIOD_SCALE_S = 12;
const PLOT_HOURS = 48;
const PREFETCH_MS = 48 * HOUR;
const SCROLL_SETTLE_MS = 150;
const GRID_FRACTIONS = [0.25, 0.5, 0.75, 1];
// Leave room above the highest point for dates and reading labels.
const PLOT_TOP = 36;
const scaleTransition =
  "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out";

type HistoryReading = StationHistory["readings"][number];
type Sample = { time: number; hour: number; reading: HistoryReading };
type HourlyValue = { time: number; observedAt: number; value: number };
type ChartPoint = { time: number; observedAt?: number; value: number };
type HistoryGap = [ChartPoint, ChartPoint];
type Window = { start: number; end: number };

const seriesLabels = {
  speed: "Speed",
  gust: "Gust",
  height: "Sig. height",
  maxHeight: "Max height",
  period: "Sig. period",
  period2: "Peak period",
  air: "Air",
  sea: "Sea",
};

const seriesFields = {
  speed: "windSpeedKmh",
  gust: "windGustKmh",
  height: "sigWaveHeightM",
  maxHeight: "maxWaveHeightM",
  period: "sigWavePeriodS",
  period2: "peakWavePeriodS",
  air: "airTempC",
  sea: "seaTempC",
} as const;

/** Each dotted line goes with the solid line drawn in the same chart. */
const secondarySeries: Partial<Record<SeriesKey, SeriesKey>> = {
  gust: "speed",
  maxHeight: "height",
  period2: "period",
};
const dottedSeries = (key: SeriesKey) => key in secondarySeries || key === "sea";

/** Buoys report different wave periods, so each is shown under its own name. */
const PERIOD_NAMES = {
  sigWavePeriodS: "Sig. period",
  meanWavePeriodS: "Mean period",
  peakWavePeriodS: "Peak period",
  maxWavePeriodS: "Max period",
} as const;
type PeriodField = keyof typeof PERIOD_NAMES;
type SeriesField = (typeof seriesFields)[SeriesKey] | PeriodField;

/** Periods in order of use to a surfer; mean is last as short wind chop drags it down. */
const PERIOD_PRIORITY = [
  "sigWavePeriodS",
  "peakWavePeriodS",
  "maxWavePeriodS",
  "meanWavePeriodS",
] as const;

/**
 * The period lines a station can draw: the first period it reports, in order of
 * priority, as the solid line. Only significant period gets a dotted line, the peak
 * period (or else the period of the biggest waves), which like the chart's other dotted
 * lines runs above the solid one.
 */
export function periodFields(readings: HistoryReading[]) {
  const reported = (field: PeriodField) => readings.some((reading) => reading[field] != null);
  const first = PERIOD_PRIORITY.find(reported);
  const fields: Partial<Record<SeriesKey, PeriodField>> = {};
  if (first) fields.period = first;
  if (first === "sigWavePeriodS") {
    const upper = (["peakWavePeriodS", "maxWavePeriodS"] as const).find(reported);
    if (upper) fields.period2 = upper;
  }
  return fields;
}
const fahrenheitScale = (unit: TemperatureUnit) => (unit === "fahrenheit" ? 1.8 : 1);

type SeriesKey = keyof typeof seriesFields;

function startOfHour(time: number) {
  const date = new Date(time);
  // Subtract elapsed time so the two occurrences of a repeated local hour stay separate.
  return (
    date.getTime() - (date.getMinutes() * 60 + date.getSeconds()) * 1000 - date.getMilliseconds()
  );
}

function hourlyValues(samples: Sample[], getValue: (reading: HistoryReading) => number | null) {
  const hours = new Map<number, HourlyValue>();
  // History pages arrive oldest first, so the last reported value wins within each hour.
  for (const { time, hour, reading } of samples) {
    const value = getValue(reading);
    if (value != null && Number.isFinite(value)) {
      hours.set(hour, { time: hour, observedAt: time, value });
    }
  }
  return [...hours.values()];
}

function plotSeries(
  samples: Sample[],
  keys: SeriesKey[],
  floor = 0,
  fields: Partial<Record<SeriesKey, SeriesField>> = {}
) {
  return keys.flatMap((key) => {
    const field = fields[key] ?? seriesFields[key];
    const readings = hourlyValues(samples, (reading) => reading[field]);
    if (!readings.length) return [];
    const points = readings.map((reading) => ({
      ...reading,
      value: Math.max(0, reading.value - floor),
    }));
    const label: string =
      field in PERIOD_NAMES ? PERIOD_NAMES[field as PeriodField] : seriesLabels[key];
    return [{ key, label, points }];
  });
}

function pointsInPlot<T extends { time: number }>(points: T[], { start, end }: Window) {
  let first = 0;
  let limit = points.length;
  while (first < limit) {
    const middle = Math.floor((first + limit) / 2);
    if (points[middle].time < start) first = middle + 1;
    else limit = middle;
  }
  let last = first;
  while (last < points.length && points[last].time <= end) last++;
  // Keep a neighbor on either side so the line crosses the edge of the plot.
  return points.slice(Math.max(0, first - 1), last + 1);
}

function convertSeries(
  lines: HistorySeries,
  convert: (value: number) => number | null,
  { start, end }: Window
) {
  return lines.map(({ key, label, points }) => {
    const chartPoints: ChartPoint[] = [];
    for (const point of points) {
      const value = convert(point.value);
      if (value == null) continue;
      chartPoints.push({ ...point, value });
    }
    // Endpoints without an observation time extend the line and get dash labels.
    const first = chartPoints[0];
    if (first && start <= end && start < first.time) {
      chartPoints.unshift({ time: start, value: first.value });
    }
    const last = chartPoints.at(-1);
    if (last && last.time < end) {
      chartPoints.push({ time: end, value: last.value });
    }
    return { key, label, points: chartPoints };
  });
}

function plotLines(lines: ReturnType<typeof convertSeries>, window: Window) {
  return lines.map(({ key, label, points }) => {
    const plotPoints = pointsInPlot(points, window);
    const gaps: HistoryGap[] = [];
    for (let index = 1; index < plotPoints.length; index++) {
      const from = plotPoints[index - 1];
      const to = plotPoints[index];
      if (to.time - from.time > HOUR) gaps.push([from, to]);
    }
    return { key, label, points: plotPoints, gaps };
  });
}

function gapValueAt(gaps: HistoryGap[], time: number) {
  const gap = gaps.find(([from, to]) => from.time < time && time < to.time);
  if (!gap) return null;
  const [from, to] = gap;
  return from.value + ((time - from.time) / (to.time - from.time)) * (to.value - from.value);
}

type LabelledSeries = { values: Map<number, { value: number }>; gaps: HistoryGap[] };

/** Lines closer than this, in pixels, count as touching when placing their labels. */
const TOUCHING_LINES = 8;
/** How many hours either side help decide which way two touching lines lean. */
const LEAN_HOURS = 2;

/** The lines that share a chart, whose labels must keep out of each other's way. */
const LINE_PAIRS: [SeriesKey, SeriesKey][] = [
  ["speed", "gust"],
  ["height", "maxHeight"],
  ["period", "period2"],
  ["air", "sea"],
];

/**
 * For each hour with both lines of a pair, whether the first line's label goes below its
 * point (and the second's above). The lower line's label goes below. While the two lines
 * touch, the side follows which line is lower over the hours around, so the labels do not
 * swap back and forth each time the lines cross by a hair.
 */
function labelSides(
  first: LabelledSeries | undefined,
  second: LabelledSeries | undefined,
  valueScale: number
) {
  const sides = new Map<number, boolean>();
  if (!first || !second) return sides;
  const valueAt = (series: LabelledSeries, time: number) =>
    series.values.get(time)?.value ?? gapValueAt(series.gaps, time);
  // How far the first line sits above the second at each hour, in pixels. Beyond touching, more distance
  // says nothing more about which way the lines lean.
  const leans: [time: number, lean: number][] = [];
  for (const time of new Set([...first.values.keys(), ...second.values.keys()])) {
    const firstValue = valueAt(first, time);
    const secondValue = valueAt(second, time);
    if (firstValue == null || secondValue == null) continue;
    const gap = (firstValue - secondValue) * valueScale;
    leans.push([time, Math.max(-TOUCHING_LINES, Math.min(TOUCHING_LINES, gap))]);
  }
  leans.sort(([a], [b]) => a - b);
  let side = false;
  leans.forEach(([time, own], index) => {
    let lean = own;
    if (Math.abs(own) < TOUCHING_LINES) {
      lean = 0;
      const from = Math.max(0, index - LEAN_HOURS);
      for (const [, near] of leans.slice(from, index + LEAN_HOURS + 1)) lean += near;
    }
    // An even balance keeps the side of the hour before.
    if (lean !== 0) side = lean < 0;
    sides.set(time, side);
  });
  return sides;
}

function Direction({
  degrees,
  isWave,
  x,
  y,
}: {
  degrees: number | null;
  isWave: boolean;
  x: number;
  y: number;
}) {
  const label = degrees == null ? "Direction not reported" : `From ${formatDir(degrees)}`;
  if (isWave && degrees != null) {
    return (
      <SwellChevrons
        deg={screenTo(degrees)}
        x={x}
        y={y}
        width={12}
        height={12}
        role="img"
        aria-label={label}
      />
    );
  }

  return (
    <svg
      className="size-3"
      viewBox="0 0 12 12"
      x={x}
      y={y}
      width={12}
      height={12}
      role="img"
      aria-label={label}
    >
      {degrees == null ? (
        <path d="M4 6h4" stroke="currentColor" strokeLinecap="round" className="opacity-60" />
      ) : (
        <path
          d="M6 1 10.5 11 6 8.6 1.5 11Z"
          fill="currentColor"
          transform={`rotate(${screenTo(degrees)} 6 6)`}
        />
      )}
    </svg>
  );
}

type HistorySeries = ReturnType<typeof plotSeries>;

function HistoryLegend({ lines, unit }: { lines: HistorySeries; unit: string }) {
  const dotted = dottedSeries;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-2xs leading-4 font-medium">
      {lines.map(({ key, label }) => (
        <span
          key={key}
          className="inline-flex items-center gap-1"
          style={{ color: HISTORY_COLORS[key] }}
        >
          {/* Drawn the way the chart draws its lines, so the dots match. */}
          <svg aria-hidden="true" width={14} height={4} className="overflow-visible">
            <line
              x1={1}
              // Past the last dot, which Safari leaves off when it falls on the line's end.
              x2={dotted(key) ? 14 : 13}
              y1={2}
              y2={2}
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray={dotted(key) ? "0 4" : undefined}
              strokeLinecap="round"
            />
          </svg>
          {label} ({unit})
        </span>
      ))}
    </div>
  );
}

const emptyChart = (
  <p className="rounded-xl bg-secondary px-3 py-4 text-sm text-muted-foreground">No readings.</p>
);

function historyMaximum(lines: HistorySeries, start: number, downloaded: Window[]) {
  const range = downloaded.find(({ start: from, end }) => from <= start && start <= end);
  let maximum = 0;
  for (const { points } of lines) {
    let next: HourlyValue | undefined;
    for (let index = points.length - 1; index >= 0; index--) {
      const point = points[index];
      if (point.time >= start) {
        maximum = Math.max(maximum, point.value);
        next = point;
        continue;
      }
      // A line can still be visible between reports or beyond its last observation.
      if (range && point.time >= range.start) {
        const value =
          next && next.time <= range.end
            ? point.value +
              ((start - point.time) / (next.time - point.time)) * (next.value - point.value)
            : point.value;
        maximum = Math.max(maximum, value);
      }
      break;
    }
  }
  return maximum;
}

/**
 * The temperature drawn at the bottom of the chart for readings from `start` on: a couple
 * of degrees below the coldest of them, for its label. Infinity when there are none.
 */
function temperatureFloorSince(samples: Sample[], start: number) {
  let coldest = Infinity;
  // The line into view starts at the reading before it.
  for (const { time, reading } of samples) {
    if (time < start - HOUR) continue;
    for (const value of [reading.airTempC, reading.seaTempC]) {
      if (value != null && Number.isFinite(value)) coldest = Math.min(coldest, value);
    }
  }
  return Number.isFinite(coldest)
    ? Math.floor((coldest - 2) / TEMPERATURE_FLOOR_STEP_C) * TEMPERATURE_FLOOR_STEP_C
    : Infinity;
}

// The left gutter labels the period and time rows.
const chartLeftMargin = 28;
const chartRightMargin = 4;
const chartTimePadding = { left: 13, right: 20 };
const chartRightInset = chartRightMargin + chartTimePadding.right;
const chartGutters = chartLeftMargin + chartTimePadding.left + chartRightInset;
const DATE_LABEL_WIDTH = 48;
const DATE_LABEL_GAP = 6;
const historyDateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const fullHistoryDateFormat = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric",
});
/** When a reading was taken, for the note on its point: "Dec 8, 5:05 PM AST". */
const observationTimeFormats: Record<TimeFormat, Intl.DateTimeFormat> = {
  "12h": new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...clockOptions("12h"),
    timeZoneName: "short",
  }),
  "24h": new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...clockOptions("24h"),
    timeZoneName: "short",
  }),
};

function nextMidnight(time: number) {
  const date = new Date(time);
  date.setDate(date.getDate() + 1);
  return date.setHours(0, 0, 0, 0);
}

function historyPlots(window: Window, newestTime: number) {
  // Keep the same tile boundaries when separate downloaded ranges join.
  const duration = PLOT_HOURS * HOUR;
  const lastTile = newestTime - Math.floor((newestTime - window.end) / duration) * duration;
  const plots = [];
  for (let tileEnd = lastTile; tileEnd >= window.start; tileEnd -= duration) {
    const start = Math.max(window.start, tileEnd - (PLOT_HOURS - 1) * HOUR);
    const end = Math.min(window.end, tileEnd);
    const hours = [];
    for (let time = start; time <= end; time += HOUR) hours.push(time);
    const midnights = [];
    for (let time = nextMidnight(start - 1); time <= end; time = nextMidnight(time)) {
      midnights.push(time);
    }
    plots.push({ start, end, hours, midnights });
  }
  return plots.reverse();
}

function downloadedWindows(history: StationHistory, pages: StationHistory[], window: Window) {
  const ranges = [
    ...pages.map(({ start, end }) => ({ start: Date.parse(start), end: Date.parse(end) })),
    { start: Date.parse(history.start), end: Date.parse(history.end) + 1 },
  ].sort((a, b) => a.start - b.start);
  const merged: Window[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push(range);
  }
  return merged
    .map(({ start, end }) => ({
      start: Math.max(window.start, startOfHour(start)),
      end: Math.min(window.end, startOfHour(end - 1)),
    }))
    .filter(({ start, end }) => start <= end);
}

function undownloadedWindows(window: Window, downloaded: Window[]) {
  const gaps: Window[] = [];
  let start = window.start;
  for (const range of downloaded) {
    if (start + HOUR <= range.start) gaps.push({ start, end: range.start - HOUR });
    start = range.end + HOUR;
  }
  if (start <= window.end) gaps.push({ start, end: window.end });
  return gaps;
}

function historyScrollDistance(scroller: HTMLDivElement) {
  const max = scroller.scrollWidth - scroller.clientWidth;
  return Math.max(0, Math.min(max, max - scroller.scrollLeft));
}

function scrollToHistoryDistance(scroller: HTMLDivElement, distance: number) {
  const left = Math.max(0, scroller.scrollWidth - scroller.clientWidth - distance);
  if (Math.abs(scroller.scrollLeft - left) > 0.5) {
    traceHistoryScroll("scrollTo.before", scroller, { target: left, requestedDistance: distance });
    scroller.scrollTo({ left, behavior: "instant" });
    traceHistoryScroll("scrollTo.after", scroller, { target: left });
  }
}

function historyDays({ start, end }: Window, timelineWidth: number) {
  const days = [];
  const labelLeft = (time: number) =>
    Math.min(
      timelineWidth - chartRightInset - (end - time) * PIXELS_PER_MS + DATE_LABEL_GAP,
      timelineWidth - DATE_LABEL_WIDTH
    );
  let left = nextMidnight(start - 1) === start ? labelLeft(start) : 0;
  for (let time = start; time <= end;) {
    const midnight = nextMidnight(time);
    const right = midnight <= end ? labelLeft(midnight) : timelineWidth;
    days.push({ time, end: midnight, left, width: right - left });
    left = right;
    time = midnight;
  }
  return days;
}

const HistoryDates = memo(function HistoryDates({
  days,
  pageEnd,
}: {
  days: ReturnType<typeof historyDays>;
  pageEnd: number;
}) {
  // Keep nearby days mounted for horizontal momentum. Vertical scrolling leaves this window alone.
  const start = pageEnd - 4 * DATE_PAGE_MS;
  const end = pageEnd + 2 * DATE_PAGE_MS;
  const visibleDays = days.filter((day) => day.end > start && day.time <= end);
  return (
    <div
      data-slot="history-dates"
      className="absolute inset-x-0 top-0 flex text-2xs leading-4 font-semibold text-muted-foreground"
      style={{ paddingLeft: visibleDays[0]?.left }}
    >
      {/* The next date pushes the sticky label off the left edge. */}
      {visibleDays.map(({ time, width }) => (
        // The padding stops the outgoing label short of the next day's line.
        <div key={time} className="shrink-0 pr-3 [contain:paint]" style={{ width }}>
          <span
            // Line up with the chart title when the plots run to the screen edge.
            className="sticky left-[var(--history-gutter,0px)] block w-max whitespace-nowrap"
            title={fullHistoryDateFormat.format(time)}
          >
            {historyDateFormat.format(time)}
          </span>
        </div>
      ))}
    </div>
  );
});

function HistoryAnnotations({
  isWave,
  lines,
  hours,
  directions,
  showDirection,
  baseline,
  xScale,
  valueScale,
  timeOffset,
  oldestTime,
  dataStart,
  labelOffset,
  heightDecimals,
  missedHours,
  timeFormat,
}: {
  isWave: boolean;
  lines: ReturnType<typeof plotLines>;
  timeFormat: TimeFormat;
  /** Hours already shaded as missed, which need no dashes for their readings. */
  missedHours: number[];
  /** Added to plotted values for their labels; temperatures are plotted above a floor. */
  labelOffset: number;
  /** Decimals in wave height labels: none in feet, where the chart has no room for them. */
  heightDecimals: number;
  hours: number[];
  directions: HourlyValue[];
  showDirection: boolean;
  baseline: number;
  xScale: (time: number) => number;
  valueScale: number;
  timeOffset: number;
  oldestTime: number;
  dataStart: number;
}) {
  const series = lines.map(({ key, label, points, gaps }) => ({
    key,
    label,
    values: new Map(points.map((point) => [point.time, point])),
    gaps,
  }));
  const seriesByKey = new Map(series.map((line) => [line.key, line]));
  // Which line of each pair is lower can change from hour to hour: a buoy's peak period
  // can dip under its significant period, and air and sea temperatures cross.
  const sides = LINE_PAIRS.flatMap(([first, second]) => {
    const below = labelSides(seriesByKey.get(first), seriesByKey.get(second), valueScale);
    return [
      [first, { below, flip: false }],
      [second, { below, flip: true }],
    ] as const;
  });
  const sideOf = new Map<SeriesKey, { below: Map<number, boolean>; flip: boolean }>(sides);
  const directionByHour = new Map(directions.map((point) => [point.time, point]));
  const missed = new Set(missedHours);
  const timeY = baseline + timeOffset;

  return (
    <g data-history-axes className="text-2xs text-foreground tabular-nums">
      {hours[0] === oldestTime && (
        <g fill="var(--muted-foreground)" textAnchor="end">
          <text x={chartLeftMargin - 6} y={timeY}>
            hour
          </text>
        </g>
      )}
      {hours.map((time) => {
        const x = xScale(time);
        const hour = new Date(time).getHours();
        const direction = directionByHour.get(time);
        const isLoadedHour = time >= dataStart && !missed.has(time);
        return (
          <g key={time} textAnchor="middle">
            {isLoadedHour &&
              series.map(({ key, label, values, gaps }) => {
                const point = values.get(time);
                const observedAt = point?.observedAt;
                const value = point?.observedAt == null ? null : point.value;
                const plotValue = point?.value ?? gapValueAt(gaps, time);
                const primaryKey = secondarySeries[key];
                const isSecondary = primaryKey !== undefined;
                const color = HISTORY_COLORS[key];
                let positionValue = plotValue;
                if (isSecondary && value == null) {
                  const primary = seriesByKey.get(primaryKey);
                  const primaryValue =
                    primary?.values.get(time)?.value ?? (primary && gapValueAt(primary.gaps, time));
                  // Keep a missing dotted reading's label above the solid line it goes with.
                  if (primaryValue != null && (plotValue == null || primaryValue > plotValue)) {
                    positionValue = primaryValue;
                  }
                }
                // With two lines, the lower one's label goes below its point and the other
                // above, keeping them apart. Alone, a label sits above its point, except
                // wind speed's, which stays inside its fill.
                const side = sideOf.get(key);
                const firstBelow = side?.below.get(time);
                const below =
                  firstBelow === undefined ? key === "speed" : firstBelow !== side?.flip;
                const labelY = positionValue == null ? (isSecondary ? -18 : -5) : below ? 15 : -9;
                return (
                  <g
                    key={key}
                    className={scaleTransition}
                    style={{ transform: `translateY(${-(positionValue ?? 0) * valueScale}px)` }}
                  >
                    <title>
                      {label}
                      {observedAt == null
                        ? " not reported"
                        : ` · ${observationTimeFormats[timeFormat].format(observedAt)}`}
                    </title>
                    {value != null && (
                      <circle
                        cx={x}
                        cy={baseline}
                        r={3.5}
                        fill={color}
                        stroke="var(--card)"
                        strokeWidth={1.5}
                      />
                    )}
                    <text
                      x={x}
                      y={baseline + labelY}
                      fill={color}
                      stroke="var(--card)"
                      strokeWidth={2}
                      paintOrder="stroke"
                      className="text-[0.625rem] font-semibold"
                    >
                      {value == null
                        ? "–"
                        : key === "height" || key === "maxHeight"
                          ? value.toFixed(heightDecimals)
                          : Math.round(value + labelOffset)}
                    </text>
                  </g>
                );
              })}
            {isLoadedHour && showDirection && (
              <g>
                {direction && (
                  <title>
                    From {formatDir(direction.value)} ·{" "}
                    {observationTimeFormats[timeFormat].format(direction.observedAt)}
                  </title>
                )}
                <Direction
                  degrees={direction?.value ?? null}
                  isWave={isWave}
                  x={x - 6}
                  y={baseline + 15}
                />
              </g>
            )}
            <text
              x={x}
              y={timeY}
              fill={hour === 0 ? "var(--foreground)" : "var(--muted-foreground)"}
              className={hour === 0 ? "font-semibold" : undefined}
            >
              {formatAxisHour(hour, timeFormat)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

type ChartTitle = "Wind" | "Waves" | "Period" | "Temperature";
const NO_DIRECTIONS: HourlyValue[] = [];

const HistoryChart = memo(function HistoryChart({
  title,
  lines,
  downloaded,
  undownloaded,
  directions,
  scale,
  window,
  units,
  days,
  pageEnd,
  temperature,
  floor,
  lineEnd,
  missedHours,
  timeFormat,
}: {
  title: ChartTitle;
  timeFormat: TimeFormat;
  /** The hour of the newest reading. Lines stop there rather than run on into missed hours. */
  lineEnd: number;
  /** Hours the station was due to report and sent nothing. */
  missedHours: number[];
  temperature: TemperatureUnit;
  /** The temperature in °C drawn at the baseline of the temperature chart. */
  floor: number;
  lines: HistorySeries;
  downloaded: Window[];
  undownloaded: Window[];
  directions: HourlyValue[];
  scale: { maximum: number; showDirection: boolean };
  window: Window;
  units: ChipUnits;
  days: ReturnType<typeof historyDays>;
  pageEnd: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setHeight(element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const isWave = title === "Waves";
  const isPeriod = title === "Period";
  const isTemperature = title === "Temperature";
  const degreeScale = fahrenheitScale(temperature);
  const unit = isTemperature
    ? TEMPERATURE_LABELS[temperature]
    : isWave
      ? heightUnit(units)
      : isPeriod
        ? "s"
        : windUnit(units);
  const { maximum, showDirection } = scale;
  const convertedMaximum = isTemperature
    ? maximum * degreeScale
    : isWave
      ? convertWaveHeight(maximum, units.waveHeight)
      : isPeriod
        ? maximum
        : convertWindSpeed(maximum, units.windSpeed);
  const minimum = isTemperature
    ? MIN_TEMPERATURE_SCALE_C * degreeScale
    : isWave
      ? units.waveHeight === "feet"
        ? MIN_WAVE_SCALE_FEET
        : MIN_WAVE_SCALE_METERS
      : isPeriod
        ? MIN_PERIOD_SCALE_S
        : (convertWindSpeed(MIN_WIND_SCALE_KMH, units.windSpeed) ?? 0);
  const labelOffset = isTemperature ? floor * degreeScale + (degreeScale === 1 ? 0 : 32) : 0;
  const yMax = Math.max(minimum, convertedMaximum ?? 0);
  const timeOffset = showDirection ? 39 : 29;
  const plotData = useMemo(
    () =>
      downloaded.flatMap((range) => {
        const converted = convertSeries(
          lines.map((line) => ({
            ...line,
            points: pointsInPlot(line.points, range).filter(
              ({ time }) => time >= range.start && time <= range.end
            ),
          })),
          (value) =>
            isTemperature
              ? value * degreeScale
              : isWave
                ? convertWaveHeight(value, units.waveHeight)
                : isPeriod
                  ? value
                  : convertWindSpeed(value, units.windSpeed),
          { start: range.start, end: Math.min(range.end, lineEnd) }
        );
        return historyPlots(range, window.end).map((plot) => ({
          plot,
          lines: plotLines(converted, plot),
          directions: pointsInPlot(directions, plot),
          missedHours: missedHours.filter((time) => time >= plot.start && time <= plot.end),
        }));
      }),
    [
      downloaded,
      window.end,
      lineEnd,
      missedHours,
      lines,
      directions,
      isWave,
      isPeriod,
      isTemperature,
      degreeScale,
      units.waveHeight,
      units.windSpeed,
    ]
  );

  return (
    <div ref={container} className="relative h-56 overflow-clip min-[360px]:h-62">
      {undownloaded.map((range) => {
        const { width, rightOffset } = plotGeometry(range, window);
        return (
          <div
            key={range.start}
            data-history-loading
            className="absolute inset-y-0 pt-16 text-xs text-muted-foreground"
            style={{ right: rightOffset, width }}
          >
            <p className="sticky left-2 flex w-max max-w-full items-center gap-1.5">
              <Spinner aria-hidden role={undefined} aria-label={undefined} className="size-3.5" />
              Loading older readings…
            </p>
          </div>
        );
      })}
      {height > 0 && (
        <>
          <div
            className="absolute inset-0"
            role="img"
            aria-label={`${title} chart, hourly ${lines.map(({ label }) => `${label.toLowerCase()} (${unit})`).join(" and ")}`}
          >
            {plotData.map(({ plot, lines, directions, missedHours }) => (
              <HistoryPlot
                key={`${unit}-${plot.end}`}
                plot={plot}
                lines={lines}
                directions={directions}
                missedHours={missedHours}
                lineEnd={lineEnd}
                timeFormat={timeFormat}
                height={height}
                yMax={yMax}
                timeOffset={timeOffset}
                window={window}
                dataStart={plot.start}
                isWave={isWave}
                showDirection={showDirection}
                labelOffset={labelOffset}
                heightDecimals={units.waveHeight === "feet" ? 0 : 1}
                floor={isTemperature ? floor * degreeScale : 0}
              />
            ))}
          </div>
          <HistoryDates days={days} pageEnd={pageEnd} />
        </>
      )}
    </div>
  );
});

function plotGeometry(plot: Window, window: Window) {
  const halfHour = HOUR_WIDTH / 2;
  const oldestPlot = plot.start === window.start;
  const newestPlot = plot.end === window.end;
  const leftInset = oldestPlot ? chartLeftMargin + chartTimePadding.left : halfHour;
  const rightInset = newestPlot ? chartRightInset : halfHour;
  const width = leftInset + (plot.end - plot.start) * PIXELS_PER_MS + rightInset;
  const left = oldestPlot ? chartLeftMargin : 0;
  const right = newestPlot ? width - chartRightMargin : width;
  const rightOffset = chartRightInset + (window.end - plot.end) * PIXELS_PER_MS - rightInset;
  return { width, leftInset, left, right, rightOffset };
}

const HistoryPlot = memo(function HistoryPlot({
  plot,
  lines,
  directions,
  missedHours,
  lineEnd,
  timeFormat,
  height,
  yMax,
  timeOffset,
  window,
  dataStart,
  isWave,
  showDirection,
  labelOffset,
  heightDecimals,
  floor,
}: {
  plot: ReturnType<typeof historyPlots>[number];
  /** Hours in this plot the station was due to report and sent nothing. */
  missedHours: number[];
  /** The hour of the newest reading, where the lines and their areas stop. */
  lineEnd: number;
  timeFormat: TimeFormat;
  labelOffset: number;
  /** Decimals in wave height labels: none in feet, where the chart has no room for them. */
  heightDecimals: number;
  /** What the plotted values are measured up from; zero except for temperatures. */
  floor: number;
  lines: ReturnType<typeof plotLines>;
  directions: HourlyValue[];
  height: number;
  yMax: number;
  timeOffset: number;
  window: Window;
  dataStart: number;
  isWave: boolean;
  showDirection: boolean;
}) {
  const clipId = useId();
  const { width, leftInset, left, right, rightOffset } = plotGeometry(plot, window);
  const baseline = height - timeOffset - 4;
  const clipTop = PLOT_TOP - 4;
  const xScale = (time: number) => leftInset + (time - plot.start) * PIXELS_PER_MS;
  const valueScale = (baseline - PLOT_TOP) / yMax;
  const missedBoxes = missedHours.map((time) => {
    const x = Math.max(left, xScale(time) - HOUR_WIDTH / 2);
    return { time, x, width: Math.min(right, xScale(time) + HOUR_WIDTH / 2) - x };
  });
  // Draw one SVG unit per reading unit, then animate the scale without rebuilding paths per frame.
  // The floor is part of that: when colder readings lower it, the line glides to its new
  // height rather than being redrawn too high and settling back.
  const pathTransform = {
    transform: `scaleY(${valueScale}) translateY(${floor}px)`,
    transformOrigin: `0 ${baseline}px`,
  };
  const paths = lines.flatMap(({ key, points }) => {
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) return [];
    const line =
      "M" +
      points.map(({ time, value }) => `${xScale(time)},${baseline - value - floor}`).join("L");
    // When the hour after the last reading was missed, the area runs on level to the edge of
    // the last reading's hour, to meet that hour's stripes, as it would meet the next reading.
    const areaEnd =
      last.time === lineEnd && missedHours.includes(lineEnd + HOUR)
        ? Math.min(right, xScale(last.time) + HOUR_WIDTH / 2)
        : xScale(last.time);
    const area =
      key === "height" || key === "speed" || key === "period"
        ? `${line}L${areaEnd},${baseline - last.value - floor}L${areaEnd},${baseline}L${xScale(first.time)},${baseline}Z`
        : null;
    return [{ key, line, area }];
  });

  return (
    <div
      className="absolute inset-y-0 overflow-hidden [content-visibility:auto]"
      style={{ right: rightOffset, width }}
    >
      <svg data-slot="chart" width={width} height={height}>
        <defs>
          <clipPath id={clipId}>
            <rect x={left} y={clipTop} width={right - left} height={baseline - clipTop} />
          </clipPath>
          {/* Pale diagonal stripes, the usual sign for "no data". */}
          <pattern
            id={`${clipId}-missed`}
            width={6}
            height={6}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1={0} y1={0} x2={0} y2={6} stroke="var(--missing-stripe)" strokeWidth={2} />
          </pattern>
        </defs>
        {/* A pale wash behind everything; its stripes go over the filled areas below. */}
        {missedBoxes.map(({ time, x, width }) => (
          <rect
            key={time}
            x={x}
            y={PLOT_TOP}
            width={width}
            height={baseline - PLOT_TOP}
            fill="var(--missing)"
          />
        ))}
        {GRID_FRACTIONS.map((fraction) => {
          const y = baseline - fraction * (baseline - PLOT_TOP);
          return (
            <line key={fraction} x1={left} x2={right} y1={y} y2={y} className="stroke-border/50" />
          );
        })}
        <g clipPath={`url(#${clipId})`}>
          <g className={scaleTransition} style={pathTransform}>
            {paths.map(
              ({ key, area }) =>
                area && (
                  <path
                    key={key}
                    d={area}
                    // Each area takes its reading card's colour, a little paler, so the chart
                    // matches the card above it and the line still stands out.
                    fill={`color-mix(in srgb, ${
                      key === "height"
                        ? BLUE_PILL_FILL
                        : key === "period"
                          ? PERIOD_PILL_FILL
                          : WIND_PILL_FILL
                    } 65%, var(--card))`}
                  />
                )
            )}
          </g>
        </g>
        {missedBoxes.map(({ time, x, width }) => (
          <rect
            key={time}
            data-history-missed={time}
            x={x}
            y={PLOT_TOP}
            width={width}
            height={baseline - PLOT_TOP}
            fill={`url(#${clipId}-missed)`}
          >
            <title>No reading</title>
          </rect>
        ))}
        {plot.midnights.map((time) => (
          <line
            key={time}
            x1={xScale(time)}
            x2={xScale(time)}
            y1={0}
            y2={baseline}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.45}
            strokeDasharray="3 3"
          />
        ))}
        <g clipPath={`url(#${clipId})`}>
          {paths.map(({ key, line }) => (
            <g key={key} className={scaleTransition} style={pathTransform}>
              <path
                data-history-line={key}
                d={line}
                fill="none"
                stroke={HISTORY_COLORS[key]}
                strokeWidth={2}
                strokeDasharray={dottedSeries(key) ? "0 4" : undefined}
                strokeLinecap={dottedSeries(key) ? "round" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </g>
        <line
          x1={left}
          x2={right}
          y1={baseline}
          y2={baseline}
          stroke="var(--muted-foreground)"
          strokeOpacity={0.6}
        />
        <HistoryAnnotations
          isWave={isWave}
          lines={lines}
          hours={plot.hours}
          directions={directions}
          showDirection={showDirection}
          baseline={baseline}
          xScale={xScale}
          valueScale={valueScale}
          timeOffset={timeOffset}
          oldestTime={window.start}
          dataStart={dataStart}
          labelOffset={labelOffset}
          heightDecimals={heightDecimals}
          missedHours={missedHours}
          timeFormat={timeFormat}
        />
      </svg>
    </div>
  );
});

function historySamples(readings: HistoryReading[]) {
  return readings.flatMap((reading) => {
    const time = Date.parse(reading.timestamp);
    return Number.isFinite(time) ? [{ time, hour: startOfHour(time), reading }] : [];
  });
}

export default function StationHistoryCharts({
  history,
  olderPages,
  windHeading,
  waveHeading,
  periodHeading,
  temperatureHeading,
  units,
  centerTime,
  headingClassName,
  schedule,
  onLoadOlder,
}: {
  /** When the station reports, so the hours it missed can be marked. */
  schedule?: ReportingSchedule | null;
  /** Side padding for headings when the plots run to the edges of the screen. */
  headingClassName?: string;
  history: StationHistory;
  olderPages: StationHistory[];
  windHeading: ReactNode;
  waveHeading: ReactNode;
  /** Shown above the wave period chart when the station reports a period. */
  periodHeading?: ReactNode;
  /** Shown above the air and sea temperature chart when the station reports either. */
  temperatureHeading?: ReactNode;
  units: ChipUnits & { temperature?: TemperatureUnit; timeFormat?: TimeFormat };
  /** Start with this time in the middle of the view, rather than at the latest reading. */
  centerTime?: number;
  onLoadOlder?: (range: HistoryRange) => void;
}) {
  const showWind = windHeading != null;
  const showWaves = waveHeading != null;
  const showTemperature = temperatureHeading != null;
  const temperature = units.temperature ?? "celsius";
  const centered = useRef(false);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollOffset = useRef(0);
  const lastPrefetchDistance = useRef<number | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [datePage, setDatePage] = useState(0);
  const initialStart = Date.parse(history.start);
  const oldest = Date.parse(history.oldest ?? "");
  const initialSamples = useMemo(() => historySamples(history.readings), [history.readings]);
  const window = useMemo(() => {
    const latest = initialSamples
      .slice()
      .reverse()
      .find(
        ({ reading }) =>
          (showWind &&
            (reading.windSpeedKmh != null ||
              reading.windGustKmh != null ||
              reading.windDirDeg != null)) ||
          (showWaves &&
            (reading.sigWaveHeightM != null ||
              reading.waveDirDeg != null ||
              reading.wavePeriodS != null))
      );
    const lineEnd = latest?.hour ?? startOfHour(Date.parse(history.end));
    // Run on past the last reading to the newest report the station has missed since, as
    // the table does, however long ago the last reading was.
    const newestMissed = latest
      ? missedReportTimes(
          initialSamples.map(({ time }) => time),
          schedule,
          latest.time,
          Date.parse(history.end)
        ).at(-1)
      : undefined;
    const end = newestMissed === undefined ? lineEnd : Math.max(lineEnd, startOfHour(newestMissed));
    return {
      start: Math.min(
        startOfHour(initialStart),
        Number.isFinite(oldest) ? startOfHour(oldest) : end,
        end - MIN_TIMELINE_MS
      ),
      end,
      lineEnd,
    };
  }, [initialSamples, history.end, initialStart, oldest, showWind, showWaves, schedule]);

  const {
    samples,
    windLines,
    waveLines,
    heightLines,
    periodLines,
    windDirections,
    waveDirections,
  } = useMemo(() => {
    const samples = [
      ...olderPages
        .slice()
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
        .flatMap((page) => historySamples(page.readings)),
      ...initialSamples,
    ];
    const windLines = showWind ? plotSeries(samples, ["speed", "gust"]) : [];
    const heightLines = showWaves ? plotSeries(samples, ["height", "maxHeight"]) : [];
    const periods = periodFields(samples.map(({ reading }) => reading));
    const periodLines = showWaves
      ? plotSeries(samples, Object.keys(periods) as SeriesKey[], 0, periods)
      : [];
    const waveLines = [...heightLines, ...periodLines];
    return {
      samples,
      windLines,
      waveLines,
      heightLines,
      periodLines,
      windDirections: windLines.length ? hourlyValues(samples, (r) => r.windDirDeg) : [],
      waveDirections: waveLines.length ? hourlyValues(samples, (r) => r.waveDirDeg) : [],
    };
  }, [initialSamples, olderPages, showWind, showWaves]);

  // An hour counts as missed when a report was due in it and the station sent nothing
  // at all that hour.
  const missedHours = useMemo(() => {
    const times = samples.map(({ time }) => time).sort((a, b) => a - b);
    const reported = new Set(samples.map(({ hour }) => hour));
    const hours = new Set<number>();
    const from = Number.isFinite(oldest) ? Math.max(window.start, oldest) : window.start;
    for (const time of missedReportTimes(times, schedule, from, Date.parse(history.end))) {
      const hour = startOfHour(time);
      if (!reported.has(hour) && hour <= window.end) hours.add(hour);
    }
    return [...hours];
  }, [samples, schedule, oldest, window, history.end]);

  const initialScaleStart = window.end - INITIAL_SCALE_MS;
  // Like the top of each scale, the bottom of the temperature chart follows the readings
  // that have been on screen. Colder ones loading out of view must not move the line.
  const [loadedFloor, setLoadedFloor] = useState(() =>
    showTemperature ? temperatureFloorSince(samples, initialScaleStart) : Infinity
  );
  const currentFloor = useRef(loadedFloor);
  const temperatureFloor = Number.isFinite(loadedFloor) ? loadedFloor : 0;
  const temperatureLines = useMemo(
    () => (showTemperature ? plotSeries(samples, ["air", "sea"], temperatureFloor) : []),
    [samples, showTemperature, temperatureFloor]
  );

  const hasCharts = windLines.length > 0 || waveLines.length > 0 || temperatureLines.length > 0;
  const viewPixels = Math.max(0, viewportWidth - chartRightInset);
  const timelineWidth = Math.max(
    viewportWidth,
    Math.ceil(chartGutters + (window.end - window.start) * PIXELS_PER_MS)
  );
  const days = useMemo(() => historyDays(window, timelineWidth), [window, timelineWidth]);
  const downloaded = useMemo(
    () => downloadedWindows(history, olderPages, window),
    [history, olderPages, window]
  );
  const undownloaded = useMemo(() => undownloadedWindows(window, downloaded), [window, downloaded]);

  const oldestScaledTime = useRef(initialScaleStart);
  const [maximums, setMaximums] = useState(() => ({
    wind: Math.max(MIN_WIND_SCALE_KMH, historyMaximum(windLines, initialScaleStart, downloaded)),
    waves: Math.max(
      MIN_WAVE_SCALE_METERS,
      historyMaximum(heightLines, initialScaleStart, downloaded)
    ),
    period: Math.max(
      MIN_PERIOD_SCALE_S,
      historyMaximum(periodLines, initialScaleStart, downloaded)
    ),
    // Kept in °C rather than above the chart's floor: the floor drops as colder
    // readings load, and that alone must not count as a new high.
    temperature:
      temperatureFloor +
      Math.max(
        MIN_TEMPERATURE_SCALE_C,
        historyMaximum(temperatureLines, initialScaleStart, downloaded)
      ),
  }));
  const currentMaximums = useRef(maximums);
  const [annotationStart, setAnnotationStart] = useState(() =>
    Math.min(startOfHour(initialStart), initialScaleStart)
  );
  const windScale = useMemo(
    () => ({
      maximum: maximums.wind,
      showDirection: windDirections.some(({ time }) => time >= annotationStart),
    }),
    [maximums.wind, windDirections, annotationStart]
  );
  const temperatureScale = useMemo(
    () => ({
      maximum: maximums.temperature - temperatureFloor,
      showDirection: false,
    }),
    [maximums.temperature, temperatureFloor]
  );
  const waveScale = useMemo(
    () => ({
      maximum: maximums.waves,
      showDirection: waveDirections.some(({ time }) => time >= annotationStart),
    }),
    [maximums.waves, waveDirections, annotationStart]
  );
  const periodScale = useMemo(
    () => ({ maximum: maximums.period, showDirection: false }),
    [maximums.period]
  );

  const visibleStart = useCallback(
    (distance: number) =>
      Math.max(window.start, startOfHour(window.end - (distance + viewPixels) / PIXELS_PER_MS)),
    [window, viewPixels]
  );

  const updateScale = useCallback(
    (distance: number, refresh = false) => {
      const start = visibleStart(distance);
      if (!refresh && start >= oldestScaledTime.current) return;
      const checkedStart = Math.min(oldestScaledTime.current, start);
      oldestScaledTime.current = checkedStart;

      const previous = currentMaximums.current;
      const wind = historyMaximum(windLines, checkedStart, downloaded);
      const waves = historyMaximum(heightLines, checkedStart, downloaded);
      const period = historyMaximum(periodLines, checkedStart, downloaded);
      const warmest = temperatureFloor + historyMaximum(temperatureLines, checkedStart, downloaded);
      // Adding the floor back can leave a temperature a hair off, which is not a new high.
      const warmer = warmest > previous.temperature + 1e-6;
      const colder =
        showTemperature && temperatureFloorSince(samples, checkedStart) < currentFloor.current;
      if (
        wind <= previous.wind &&
        waves <= previous.waves &&
        period <= previous.period &&
        !warmer &&
        !colder
      ) {
        return;
      }

      // Include nearby peaks in the same rescale, even if they span multiple screens.
      const lookaheadStart = Math.max(window.start, checkedStart - SCALE_LOOKAHEAD_MS);
      oldestScaledTime.current = lookaheadStart;
      const next = {
        wind: Math.max(previous.wind, historyMaximum(windLines, lookaheadStart, downloaded)),
        waves: Math.max(previous.waves, historyMaximum(heightLines, lookaheadStart, downloaded)),
        period: Math.max(previous.period, historyMaximum(periodLines, lookaheadStart, downloaded)),
        temperature: Math.max(
          previous.temperature,
          temperatureFloor + historyMaximum(temperatureLines, lookaheadStart, downloaded)
        ),
      };
      currentMaximums.current = next;
      setMaximums(next);
      if (colder) {
        currentFloor.current = Math.min(
          currentFloor.current,
          temperatureFloorSince(samples, lookaheadStart)
        );
        setLoadedFloor(currentFloor.current);
      }
    },
    [
      visibleStart,
      window.start,
      windLines,
      heightLines,
      periodLines,
      temperatureLines,
      temperatureFloor,
      samples,
      showTemperature,
      downloaded,
    ]
  );

  const prefetch = useCallback(
    (distance: number) => {
      if (!onLoadOlder || !hasCharts || !viewportWidth) return;
      if (
        lastPrefetchDistance.current != null &&
        Math.abs(distance - lastPrefetchDistance.current) < viewPixels / 2
      ) {
        return;
      }
      const towardOlder = distance >= (lastPrefetchDistance.current ?? 0);
      lastPrefetchDistance.current = distance;
      const right = window.end - Math.max(0, distance - chartRightInset) / PIXELS_PER_MS;
      const left = window.end - (distance + viewPixels) / PIXELS_PER_MS;
      // Fetch the visible range first if a jump outruns the prefetch.
      for (const time of [left, right, towardOlder ? left - PREFETCH_MS : right + PREFETCH_MS]) {
        const range = historyRangeAt(time, initialStart, oldest);
        if (range) onLoadOlder(range);
      }
    },
    [onLoadOlder, hasCharts, viewportWidth, viewPixels, window.end, initialStart, oldest]
  );

  const finishScroll = useCallback(() => {
    if (!scroller) return;
    const distance = historyScrollDistance(scroller);
    traceHistoryScroll("scrollend", scroller);
    setAnnotationStart((start) => Math.min(start, visibleStart(distance)));
    prefetch(distance);
  }, [scroller, visibleStart, prefetch]);

  useEffect(() => {
    if (!scroller) return;
    const stopTrace = observeHistoryScroll(scroller);
    return stopTrace;
  }, [scroller]);

  useEffect(() => {
    if (!scroller) return;
    scroller.addEventListener("scrollend", finishScroll);
    return () => {
      scroller.removeEventListener("scrollend", finishScroll);
      clearTimeout(settleTimer.current);
    };
  }, [scroller, finishScroll]);

  useLayoutEffect(() => {
    if (!scroller) return;
    const measure = () => {
      if (scroller.clientWidth > 0) setViewportWidth(scroller.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scroller]);

  useLayoutEffect(() => {
    if (!scroller || !hasCharts || !viewportWidth) return;
    if (centerTime != null && !centered.current) {
      centered.current = true;
      scrollOffset.current = Math.max(
        0,
        chartRightInset + (window.end - centerTime) * PIXELS_PER_MS - viewportWidth / 2
      );
    }
    const distance = Math.min(scroller.scrollWidth - scroller.clientWidth, scrollOffset.current);
    scrollOffset.current = distance;
    setDatePage(Math.floor(distance / DATE_PAGE_WIDTH));
    setAnnotationStart((start) => Math.min(start, visibleStart(distance)));
    lastPrefetchDistance.current = null;
    scrollToHistoryDistance(scroller, distance);
  }, [scroller, hasCharts, viewportWidth, timelineWidth, visibleStart, centerTime, window.end]);

  useEffect(() => {
    if (scroller) prefetch(historyScrollDistance(scroller));
  }, [scroller, prefetch]);

  useLayoutEffect(() => {
    if (scroller && viewportWidth) {
      // New pages may fill a range the user has already reached.
      updateScale(historyScrollDistance(scroller), true);
    }
  }, [scroller, viewportWidth, updateScale]);

  useLayoutEffect(() => {
    if (!scroller || !viewportWidth) return;
    traceHistoryScroll("history.rendered", scroller, {
      pages: olderPages.length,
      ranges: downloaded.length,
      timelineWidth,
      windMaximum: maximums.wind,
      waveMaximum: maximums.waves,
    });
  }, [scroller, olderPages.length, downloaded.length, viewportWidth, timelineWidth, maximums]);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const source = event.currentTarget;
    const distance = historyScrollDistance(source);
    const previous = scrollOffset.current;
    traceHistoryScroll("scroll", source, {
      deltaDistance: distance - previous,
      eventTime: event.timeStamp,
    });
    if (Math.abs(previous - distance) < 1) return;
    scrollOffset.current = distance;
    const page = Math.floor(distance / DATE_PAGE_WIDTH);
    if (page !== Math.floor(previous / DATE_PAGE_WIDTH)) setDatePage(page);
    if (!("onscrollend" in source)) {
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(finishScroll, SCROLL_SETTLE_MS);
    }
    updateScale(distance);
    prefetch(distance);
  }

  const charts = [
    {
      title: "Waves" as const,
      heading: waveHeading,
      lines: heightLines,
      unit: heightUnit(units),
      directions: waveDirections,
      scale: waveScale,
    },
    {
      title: "Period" as const,
      // Leave the chart out for buoys that report no wave period.
      heading: periodLines.length > 0 ? periodHeading : null,
      lines: periodLines,
      unit: "s",
      directions: NO_DIRECTIONS,
      scale: periodScale,
    },
    {
      title: "Wind" as const,
      heading: windHeading,
      lines: windLines,
      unit: windUnit(units),
      directions: windDirections,
      scale: windScale,
    },
    {
      title: "Temperature" as const,
      // Leave the chart out for stations that report no temperatures.
      heading: temperatureLines.length > 0 ? temperatureHeading : null,
      lines: temperatureLines,
      unit: TEMPERATURE_LABELS[temperature],
      directions: NO_DIRECTIONS,
      scale: temperatureScale,
    },
  ].filter(({ heading }) => heading != null);
  if (!charts.length) return null;
  const oldestDownloaded = olderPages.reduce(
    (start, page) => Math.min(start, Date.parse(page.start)),
    initialStart
  );
  const olderRange = historyRangeAt(oldestDownloaded - 1, initialStart, oldest);

  return (
    <div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-y-1.5">
        {/* The headings stay fixed above the dates and plots in the shared scroller. */}
        {charts.map(({ title, heading, lines, unit }, index) => (
          <div
            key={title}
            className={`pointer-events-none z-1 col-start-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 bg-card${index > 0 ? " pt-3" : ""} ${headingClassName ?? ""}`}
            style={{ gridRow: 2 * index + 1 }}
          >
            {heading}
            {lines.length > 0 && <HistoryLegend lines={lines} unit={unit} />}
          </div>
        ))}
        {charts.map(
          ({ title, lines }, index) =>
            lines.length === 0 && (
              <div
                key={title}
                className={`z-1 col-start-1 ${headingClassName ?? ""}`}
                style={{ gridRow: 2 * index + 2 }}
              >
                {emptyChart}
              </div>
            )
        )}
        <div
          ref={setScroller}
          dir="ltr"
          onScroll={handleScroll}
          className="col-start-1 grid grid-rows-subgrid overflow-x-auto overscroll-x-none scrollbar-none [overflow-anchor:none] focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 [&::-webkit-scrollbar]:hidden"
          style={{ gridRow: `1 / span ${2 * charts.length}` }}
          role={hasCharts ? "region" : undefined}
          aria-label={hasCharts ? "Station history plots" : undefined}
          tabIndex={hasCharts ? 0 : undefined}
        >
          <div
            className="row-span-full grid grid-rows-subgrid"
            style={{ width: hasCharts ? timelineWidth : undefined }}
          >
            {charts.map(
              ({ title, lines, directions, scale }, index) =>
                lines.length > 0 && (
                  <section
                    key={title}
                    data-history-plot={title.toLowerCase()}
                    aria-label={title}
                    style={{ gridRow: 2 * index + 2 }}
                  >
                    {viewportWidth > 0 && (
                      <HistoryChart
                        title={title}
                        lines={lines}
                        downloaded={downloaded}
                        undownloaded={undownloaded}
                        directions={directions}
                        scale={scale}
                        window={window}
                        units={units}
                        temperature={temperature}
                        floor={temperatureFloor}
                        days={days}
                        pageEnd={window.end - datePage * DATE_PAGE_MS}
                        lineEnd={window.lineEnd}
                        missedHours={missedHours}
                        timeFormat={units.timeFormat ?? "12h"}
                      />
                    )}
                  </section>
                )
            )}
          </div>
        </div>
      </div>
      {!hasCharts &&
        olderRange &&
        Date.parse(olderRange.start) < oldestDownloaded &&
        onLoadOlder && (
          <Button type="button" size="sm" onClick={() => onLoadOlder(olderRange)}>
            Load older readings
          </Button>
        )}
    </div>
  );
}
