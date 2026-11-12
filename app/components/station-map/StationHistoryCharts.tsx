import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from "react";
import { Button } from "@/components/ui/button";
import type { StationHistory } from "@/routes/station-history";
import { convertWaveHeight, convertWindSpeed, formatDir } from "@/lib/formatting";
import { historyRangeAt, type HistoryRange } from "@/lib/station-history-range";
import { cn } from "@/lib/utils";
import { observeHistoryScroll, traceHistoryScroll } from "./history-scroll-trace";
import { BLUE_PILL_FILL, heightUnit, screenTo, windUnit } from "./scales";
import { SwellChevrons } from "./SwellChevrons";
import type { ChipUnits } from "./types";

const HOUR = 60 * 60 * 1000;
const HISTORY_VIEW_MS = 12 * HOUR;
const INITIAL_SCALE_MS = 24 * HOUR;
const PLOT_HOURS = 48;
const PREFETCH_MS = 48 * HOUR;
const SCROLL_SETTLE_MS = 150;
const GRID_FRACTIONS = [0, 0.25, 0.5, 0.75];
const PLOT_TOP = 13;

type HistoryReading = StationHistory["readings"][number];
type Sample = { time: number; hour: number; reading: HistoryReading };
type HourlyValue = { time: number; observedAt: number; value: number };
type ChartPoint = { time: number; observedAt?: number; value: number };
type HistoryGap = [ChartPoint, ChartPoint];
type Window = { start: number; end: number };
const noHourlyValues: HourlyValue[] = [];

const chartConfig = {
  speed: { label: "Speed", color: "#4836dc" },
  gust: { label: "Gust", color: "#f65096" },
  height: { label: "Height", color: "#396ba2" },
};

const seriesFields = {
  speed: "windSpeedKmh",
  gust: "windGustKmh",
  height: "sigWaveHeightM",
} as const;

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

function plotSeries(samples: Sample[], keys: SeriesKey[]) {
  return keys.flatMap((key) => {
    const readings = hourlyValues(samples, (reading) => reading[seriesFields[key]]);
    if (!readings.length) return [];
    const points = readings.map((reading) => ({ ...reading, value: Math.max(0, reading.value) }));
    return [{ key, points }];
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
  return lines.map(({ key, points }) => {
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
    return { key, points: chartPoints };
  });
}

function plotLines(lines: ReturnType<typeof convertSeries>, window: Window) {
  return lines.map(({ key, points }) => {
    const plotPoints = pointsInPlot(points, window);
    const gaps: HistoryGap[] = [];
    for (let index = 1; index < plotPoints.length; index++) {
      const from = plotPoints[index - 1];
      const to = plotPoints[index];
      if (to.time - from.time > HOUR) gaps.push([from, to]);
    }
    return { key, points: plotPoints, gaps };
  });
}

function gapValueAt(gaps: HistoryGap[], time: number) {
  const gap = gaps.find(([from, to]) => from.time < time && time < to.time);
  if (!gap) return null;
  const [from, to] = gap;
  return from.value + ((time - from.time) / (to.time - from.time)) * (to.value - from.value);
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

function ChartHeading({
  title,
  lines,
  unit,
}: {
  title: string;
  lines: HistorySeries;
  unit: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 className="text-sm font-medium">{title}</h3>
      {lines.length > 0 && (
        <div className="flex gap-3 text-[0.6875rem] leading-4 font-medium">
          {lines.map(({ key }) => (
            <span
              key={key}
              className="inline-flex items-center gap-1"
              style={{ color: chartConfig[key].color }}
            >
              <span
                className="w-3 border-t-2"
                style={{
                  borderColor: chartConfig[key].color,
                  borderTopStyle: key === "gust" ? "dotted" : "solid",
                }}
                aria-hidden="true"
              />
              {chartConfig[key].label} ({unit})
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const emptyChart = (
  <p className="rounded-xl bg-secondary px-3 py-4 text-sm text-muted-foreground">
    No recent readings.
  </p>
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

// The left gutter labels the period and time rows.
const chartLeftMargin = 28;
const chartRightMargin = 4;
const chartTimePadding = { left: 13, right: 12 };
const chartRightInset = chartRightMargin + chartTimePadding.right;
const chartGutters = chartLeftMargin + chartTimePadding.left + chartRightInset;
const historyDateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const fullHistoryDateFormat = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric",
});
const observationTimeFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZoneName: "short",
});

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

function historyDays({ start, end }: Window, timelineWidth: number, pixelsPerMs: number) {
  const days = [];
  const newestTickX = timelineWidth - chartRightInset;
  let left = 0;
  for (let time = start; time <= end;) {
    const midnight = nextMidnight(time);
    const right = midnight <= end ? newestTickX - (end - midnight) * pixelsPerMs : timelineWidth;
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
  const start = pageEnd - 4 * HISTORY_VIEW_MS;
  const end = pageEnd + 2 * HISTORY_VIEW_MS;
  const visibleDays = days.filter((day) => day.end > start && day.time <= end);
  return (
    <div
      data-slot="history-dates"
      className="flex h-5 text-xs leading-4 text-muted-foreground"
      style={{ paddingLeft: visibleDays[0]?.left }}
    >
      {/* Each day bounds its sticky label so the next date pushes it off the left edge. */}
      {/* Contain paint for complete days. End labels can extend outside a partial day. */}
      {visibleDays.map((day) => {
        const { time, width } = day;
        const last = day === days.at(-1);
        return (
          <div
            key={time}
            className={cn(
              "shrink-0",
              !last && "pr-2",
              !last && day !== days[0] && "[contain:paint]"
            )}
            style={{ width }}
          >
            <span
              className="sticky left-0 block w-max whitespace-nowrap"
              style={{ translate: last ? `min(0px, calc(${width}px - 100%))` : undefined }}
              title={fullHistoryDateFormat.format(time)}
            >
              {historyDateFormat.format(time)}
            </span>
          </div>
        );
      })}
    </div>
  );
});

function HistoryAnnotations({
  isWave,
  lines,
  hours,
  directions,
  periods,
  showDirection,
  showPeriod,
  baseline,
  xScale,
  yScale,
  timeOffset,
  oldestTime,
  dataStart,
  newestTime,
  labelEvery,
}: {
  isWave: boolean;
  lines: ReturnType<typeof plotLines>;
  hours: number[];
  directions: HourlyValue[];
  periods: HourlyValue[];
  showDirection: boolean;
  showPeriod: boolean;
  baseline: number;
  xScale: (time: number) => number;
  yScale: (value: number) => number;
  timeOffset: number;
  oldestTime: number;
  dataStart: number;
  newestTime: number;
  labelEvery: number;
}) {
  const series = lines.map(({ key, points, gaps }) => ({
    key,
    values: new Map(points.map((point) => [point.time, point])),
    gaps,
  }));
  const speed = series.find(({ key }) => key === "speed");
  const directionByHour = new Map(directions.map((point) => [point.time, point]));
  const periodByHour = new Map(periods.map((point) => [point.time, point]));
  const timeY = baseline + timeOffset;
  const periodY = timeY - 15;

  return (
    <g data-history-axes className="text-[0.6875rem] text-foreground tabular-nums">
      {hours[0] === oldestTime && (
        <g fill="var(--muted-foreground)" textAnchor="end">
          {showPeriod && (
            <text x={chartLeftMargin - 6} y={periodY}>
              s
            </text>
          )}
          <text x={chartLeftMargin - 6} y={timeY}>
            hour
          </text>
        </g>
      )}
      {hours.map((time) => {
        const x = xScale(time);
        const hour = new Date(time).getHours();
        const direction = directionByHour.get(time);
        const period = periodByHour.get(time);
        const isLoadedHour = time >= dataStart;
        const showLabel = ((newestTime - time) / HOUR) % labelEvery === 0;
        return (
          <g key={time} textAnchor="middle">
            {isLoadedHour &&
              series.map(({ key, values, gaps }) => {
                const point = values.get(time);
                const observedAt = point?.observedAt;
                const value = point?.observedAt == null ? null : point.value;
                if (value == null && !showLabel) return null;
                const plotValue = point?.value ?? gapValueAt(gaps, time);
                const isGust = key === "gust";
                const color = chartConfig[key].color;
                let positionValue = plotValue;
                if (isGust && value == null) {
                  const speedValue =
                    speed?.values.get(time)?.value ?? (speed && gapValueAt(speed.gaps, time));
                  // Keep missing gust labels above the wind-speed fill.
                  if (speedValue != null && (plotValue == null || speedValue > plotValue)) {
                    positionValue = speedValue;
                  }
                }
                const labelY =
                  positionValue == null
                    ? baseline - (isGust ? 18 : 5)
                    : yScale(positionValue) + (key === "speed" ? 15 : -9);
                return (
                  <g key={key}>
                    <title>
                      {chartConfig[key].label}
                      {observedAt == null
                        ? " not reported"
                        : ` · ${observationTimeFormat.format(observedAt)}`}
                    </title>
                    {value != null && (
                      <circle
                        cx={x}
                        cy={yScale(value)}
                        r={showLabel ? 3.5 : 2}
                        fill={color}
                        stroke="var(--card)"
                        strokeWidth={1.5}
                      />
                    )}
                    {showLabel && (
                      <text
                        x={x}
                        y={labelY}
                        fill={color}
                        stroke="var(--card)"
                        strokeWidth={2}
                        paintOrder="stroke"
                        className="font-semibold"
                      >
                        {value == null
                          ? "–"
                          : key === "height"
                            ? value.toFixed(1)
                            : Math.round(value)}
                      </text>
                    )}
                  </g>
                );
              })}
            {isLoadedHour && showDirection && (
              <g>
                {direction && (
                  <title>
                    From {formatDir(direction.value)} ·{" "}
                    {observationTimeFormat.format(direction.observedAt)}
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
            {isLoadedHour && showPeriod && (
              <g>
                <title>
                  {period
                    ? `Period · ${observationTimeFormat.format(period.observedAt)}`
                    : "Period not reported"}
                </title>
                <text x={x} y={periodY} fill="currentColor" className="font-medium">
                  {period == null ? "–" : Math.round(period.value)}
                </text>
              </g>
            )}
            <text
              x={x}
              y={timeY}
              fill={hour === 0 ? "var(--foreground)" : "var(--muted-foreground)"}
              className={hour === 0 ? "font-semibold" : undefined}
            >
              {`${hour % 12 || 12}${hour < 12 ? "a" : "p"}`}
            </text>
          </g>
        );
      })}
    </g>
  );
}

const HistoryChart = memo(function HistoryChart({
  title,
  lines,
  downloaded,
  undownloaded,
  directions,
  periods,
  scale,
  window,
  units,
  pixelsPerMs,
  labelEvery,
}: {
  title: "Wind" | "Waves";
  lines: HistorySeries;
  downloaded: Window[];
  undownloaded: Window[];
  directions: HourlyValue[];
  periods: HourlyValue[];
  scale: { maximum: number; showDirection: boolean; showPeriod: boolean };
  window: Window;
  units: ChipUnits;
  pixelsPerMs: number;
  labelEvery: number;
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
  const unit = isWave ? heightUnit(units) : windUnit(units);
  const { maximum, showDirection, showPeriod } = scale;
  const convertedMaximum = isWave
    ? convertWaveHeight(maximum, units.waveHeight)
    : convertWindSpeed(maximum, units.windSpeed);
  const yMax = Math.max(isWave ? 1 : 5, convertedMaximum ?? 0) * 1.15;
  const timeOffset = (showDirection ? 39 : 29) + (showPeriod ? 15 : 0);
  const plotData = useMemo(
    () =>
      downloaded.flatMap((range) => {
        const converted = convertSeries(
          lines.map(({ key, points }) => ({
            key,
            points: pointsInPlot(points, range).filter(
              ({ time }) => time >= range.start && time <= range.end
            ),
          })),
          (value) =>
            isWave
              ? convertWaveHeight(value, units.waveHeight)
              : convertWindSpeed(value, units.windSpeed),
          range
        );
        return historyPlots(range, window.end).map((plot) => ({
          plot,
          lines: plotLines(converted, plot),
          directions: pointsInPlot(directions, plot),
          periods: pointsInPlot(periods, plot),
        }));
      }),
    [downloaded, window.end, lines, directions, periods, isWave, units.waveHeight, units.windSpeed]
  );

  return (
    <div
      ref={container}
      className="relative h-62 overflow-clip min-[360px]:h-68"
      role="img"
      aria-label={`${title} chart, latest readings by hour (${unit})`}
    >
      {undownloaded.map((range) => {
        const { width, rightOffset } = plotGeometry(range, window, pixelsPerMs);
        return (
          <div
            key={range.start}
            data-history-loading
            className="absolute inset-y-0 pt-16 text-xs text-muted-foreground"
            style={{ right: rightOffset, width }}
          >
            <p className="sticky left-2 w-max max-w-full">Loading older readings…</p>
          </div>
        );
      })}
      {height > 0 &&
        plotData.map(({ plot, lines, directions, periods }) => (
          <HistoryPlot
            key={plot.end}
            plot={plot}
            lines={lines}
            directions={directions}
            periods={periods}
            height={height}
            yMax={yMax}
            timeOffset={timeOffset}
            window={window}
            dataStart={plot.start}
            pixelsPerMs={pixelsPerMs}
            labelEvery={labelEvery}
            isWave={isWave}
            showDirection={showDirection}
            showPeriod={showPeriod}
          />
        ))}
    </div>
  );
});

function plotGeometry(plot: Window, window: Window, pixelsPerMs: number) {
  const halfHour = (HOUR / 2) * pixelsPerMs;
  const oldestPlot = plot.start === window.start;
  const newestPlot = plot.end === window.end;
  const leftInset = oldestPlot ? chartLeftMargin + chartTimePadding.left : halfHour;
  const rightInset = newestPlot ? chartRightInset : halfHour;
  const width = leftInset + (plot.end - plot.start) * pixelsPerMs + rightInset;
  const left = oldestPlot ? chartLeftMargin : 0;
  const right = newestPlot ? width - chartRightMargin : width;
  const rightOffset = chartRightInset + (window.end - plot.end) * pixelsPerMs - rightInset;
  return { width, leftInset, left, right, rightOffset };
}

const HistoryPlot = memo(function HistoryPlot({
  plot,
  lines,
  directions,
  periods,
  height,
  yMax,
  timeOffset,
  window,
  dataStart,
  pixelsPerMs,
  labelEvery,
  isWave,
  showDirection,
  showPeriod,
}: {
  plot: ReturnType<typeof historyPlots>[number];
  lines: ReturnType<typeof plotLines>;
  directions: HourlyValue[];
  periods: HourlyValue[];
  height: number;
  yMax: number;
  timeOffset: number;
  window: Window;
  dataStart: number;
  pixelsPerMs: number;
  labelEvery: number;
  isWave: boolean;
  showDirection: boolean;
  showPeriod: boolean;
}) {
  const clipId = useId();
  const { width, leftInset, left, right, rightOffset } = plotGeometry(plot, window, pixelsPerMs);
  const baseline = height - timeOffset - 4;
  const xScale = (time: number) => leftInset + (time - plot.start) * pixelsPerMs;
  const yScale = (value: number) => baseline - (value / yMax) * (baseline - PLOT_TOP);
  const paths = lines.flatMap(({ key, points }) => {
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) return [];
    const line =
      "M" + points.map(({ time, value }) => `${xScale(time)},${yScale(value)}`).join("L");
    const area = `${line}L${xScale(last.time)},${baseline}L${xScale(first.time)},${baseline}Z`;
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
            <rect x={left} y={PLOT_TOP} width={right - left} height={baseline - PLOT_TOP} />
          </clipPath>
        </defs>
        {GRID_FRACTIONS.map((fraction) => {
          const y = baseline - fraction * (baseline - PLOT_TOP);
          return (
            <line key={fraction} x1={left} x2={right} y1={y} y2={y} className="stroke-border/50" />
          );
        })}
        {plot.midnights.map((time) => (
          <line
            key={time}
            x1={xScale(time)}
            x2={xScale(time)}
            y1={PLOT_TOP}
            y2={baseline}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.45}
            strokeDasharray="3 3"
          />
        ))}
        <g clipPath={`url(#${clipId})`}>
          {paths
            .filter(({ key }) => key !== "gust")
            .map(({ key, area }) => (
              <path
                key={key}
                d={area}
                fill={
                  key === "height"
                    ? BLUE_PILL_FILL
                    : `color-mix(in oklab, ${chartConfig.speed.color} 13%, var(--card))`
                }
              />
            ))}
          {paths.map(({ key, line }) => (
            <path
              key={key}
              data-history-line={key}
              d={line}
              fill="none"
              stroke={chartConfig[key].color}
              strokeWidth={2}
              strokeDasharray={key === "gust" ? "0 4" : undefined}
              strokeLinecap={key === "gust" ? "round" : undefined}
            />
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
          periods={periods}
          showDirection={showDirection}
          showPeriod={showPeriod}
          baseline={baseline}
          xScale={xScale}
          yScale={yScale}
          timeOffset={timeOffset}
          oldestTime={window.start}
          dataStart={dataStart}
          newestTime={window.end}
          labelEvery={labelEvery}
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
  showWind,
  showWaves,
  units,
  onLoadOlder,
}: {
  history: StationHistory;
  olderPages: StationHistory[];
  showWind: boolean;
  showWaves: boolean;
  units: ChipUnits;
  onLoadOlder?: (range: HistoryRange) => void;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollOffset = useRef(0);
  const previousViewPixels = useRef<number | null>(null);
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
    const end = latest?.hour ?? startOfHour(Date.parse(history.end));
    return {
      start: Math.min(
        startOfHour(initialStart),
        Number.isFinite(oldest) ? startOfHour(oldest) : end,
        end - 2 * HISTORY_VIEW_MS
      ),
      end,
    };
  }, [initialSamples, history.end, initialStart, oldest, showWind, showWaves]);

  const { windLines, waveLines, windDirections, waveDirections, wavePeriods } = useMemo(() => {
    const samples = [
      ...olderPages
        .slice()
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
        .flatMap((page) => historySamples(page.readings)),
      ...initialSamples,
    ];
    const windLines = showWind ? plotSeries(samples, ["speed", "gust"]) : [];
    const waveLines = showWaves ? plotSeries(samples, ["height"]) : [];
    return {
      windLines,
      waveLines,
      windDirections: windLines.length ? hourlyValues(samples, (r) => r.windDirDeg) : [],
      waveDirections: waveLines.length ? hourlyValues(samples, (r) => r.waveDirDeg) : [],
      wavePeriods: waveLines.length ? hourlyValues(samples, (r) => r.wavePeriodS) : [],
    };
  }, [initialSamples, olderPages, showWind, showWaves]);

  const hasCharts = windLines.length > 0 || waveLines.length > 0;
  const viewPixels = Math.max(1, viewportWidth - chartRightInset);
  const pixelsPerMs = viewPixels / HISTORY_VIEW_MS;
  const timelineWidth = Math.ceil(chartGutters + (window.end - window.start) * pixelsPerMs);
  const days = useMemo(
    () => historyDays(window, timelineWidth, pixelsPerMs),
    [window, timelineWidth, pixelsPerMs]
  );
  const downloaded = useMemo(
    () => downloadedWindows(history, olderPages, window),
    [history, olderPages, window]
  );
  const undownloaded = useMemo(() => undownloadedWindows(window, downloaded), [window, downloaded]);
  const labelEvery = Math.ceil(24 / (HOUR * pixelsPerMs));

  const initialScaleStart = window.end - INITIAL_SCALE_MS;
  const oldestScaledTime = useRef(initialScaleStart);
  const [maximums, setMaximums] = useState(() => ({
    wind: historyMaximum(windLines, initialScaleStart, downloaded),
    waves: historyMaximum(waveLines, initialScaleStart, downloaded),
  }));
  const currentMaximums = useRef(maximums);
  const [annotationStart, setAnnotationStart] = useState(() =>
    Math.min(startOfHour(initialStart), initialScaleStart)
  );
  const windScale = useMemo(
    () => ({
      maximum: maximums.wind,
      showDirection: windDirections.some(({ time }) => time >= annotationStart),
      showPeriod: false,
    }),
    [maximums.wind, windDirections, annotationStart]
  );
  const waveScale = useMemo(
    () => ({
      maximum: maximums.waves,
      showDirection: waveDirections.some(({ time }) => time >= annotationStart),
      showPeriod: wavePeriods.some(({ time }) => time >= annotationStart),
    }),
    [maximums.waves, waveDirections, wavePeriods, annotationStart]
  );

  const visibleStart = useCallback(
    (distance: number) =>
      Math.max(window.start, startOfHour(window.end - (distance + viewPixels) / pixelsPerMs)),
    [window, viewPixels, pixelsPerMs]
  );

  const updateScale = useCallback(
    (distance: number, refresh = false) => {
      const start = visibleStart(distance);
      if (!refresh && start >= oldestScaledTime.current) return;
      oldestScaledTime.current = Math.min(oldestScaledTime.current, start);

      // Check when another hour enters view and redraw only when it raises a maximum.
      const previous = currentMaximums.current;
      const next = {
        wind: Math.max(
          previous.wind,
          historyMaximum(windLines, oldestScaledTime.current, downloaded)
        ),
        waves: Math.max(
          previous.waves,
          historyMaximum(waveLines, oldestScaledTime.current, downloaded)
        ),
      };
      if (next.wind === previous.wind && next.waves === previous.waves) return;
      currentMaximums.current = next;
      setMaximums(next);
    },
    [visibleStart, windLines, waveLines, downloaded]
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
      const right = window.end - Math.max(0, distance - chartRightInset) / pixelsPerMs;
      const left = window.end - (distance + viewPixels) / pixelsPerMs;
      // Fetch the visible range first if a jump outruns the prefetch.
      for (const time of [left, right, towardOlder ? left - PREFETCH_MS : right + PREFETCH_MS]) {
        const range = historyRangeAt(time, initialStart, oldest);
        if (range) onLoadOlder(range);
      }
    },
    [
      onLoadOlder,
      hasCharts,
      viewportWidth,
      viewPixels,
      window.end,
      pixelsPerMs,
      initialStart,
      oldest,
    ]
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
    const previous = previousViewPixels.current ?? viewPixels;
    previousViewPixels.current = viewPixels;
    const distance = Math.min(
      scroller.scrollWidth - scroller.clientWidth,
      (scrollOffset.current * viewPixels) / previous
    );
    scrollOffset.current = distance;
    setDatePage(Math.floor(distance / viewPixels));
    lastPrefetchDistance.current = null;
    scrollToHistoryDistance(scroller, distance);
  }, [scroller, hasCharts, viewportWidth, viewPixels]);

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
    const page = Math.floor(distance / viewPixels);
    if (page !== Math.floor(previous / viewPixels)) setDatePage(page);
    if (!("onscrollend" in source)) {
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(finishScroll, SCROLL_SETTLE_MS);
    }
    updateScale(distance);
    prefetch(distance);
  }

  const charts = [
    {
      title: "Wind" as const,
      shown: showWind,
      lines: windLines,
      directions: windDirections,
      periods: noHourlyValues,
      scale: windScale,
      unit: windUnit(units),
    },
    {
      title: "Waves" as const,
      shown: showWaves,
      lines: waveLines,
      directions: waveDirections,
      periods: wavePeriods,
      scale: waveScale,
      unit: heightUnit(units),
    },
  ].filter(({ shown }) => shown);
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
        {charts.map(({ title, lines, unit }, index) => (
          <div
            key={title}
            className="pointer-events-none z-1 col-start-1 bg-card"
            style={{ gridRow: 2 * index + 1 }}
          >
            <ChartHeading title={title} lines={lines} unit={unit} />
          </div>
        ))}
        {charts.map(
          ({ title, lines }, index) =>
            lines.length === 0 && (
              <div key={title} className="z-1 col-start-1" style={{ gridRow: 2 * index + 2 }}>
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
              ({ title, lines, directions, periods, scale }, index) =>
                lines.length > 0 && (
                  <section
                    key={title}
                    data-history-plot={title.toLowerCase()}
                    aria-label={title}
                    style={{ gridRow: 2 * index + 2 }}
                  >
                    {viewportWidth > 0 && (
                      <>
                        <HistoryDates
                          days={days}
                          pageEnd={window.end - datePage * HISTORY_VIEW_MS}
                        />
                        <HistoryChart
                          title={title}
                          lines={lines}
                          downloaded={downloaded}
                          undownloaded={undownloaded}
                          directions={directions}
                          periods={periods}
                          scale={scale}
                          window={window}
                          units={units}
                          pixelsPerMs={pixelsPerMs}
                          labelEvery={labelEvery}
                        />
                      </>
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
