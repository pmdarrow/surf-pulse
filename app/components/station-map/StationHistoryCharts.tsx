import {
  Component,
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
import type { StationHistory } from "@/routes/station-history";
import { convertWaveHeight, convertWindSpeed, formatDir } from "@/lib/formatting";
import { BLUE_PILL_FILL, heightUnit, screenTo, windUnit } from "./scales";
import { SwellChevrons } from "./SwellChevrons";
import type { ChipUnits } from "./types";

const HOUR = 60 * 60 * 1000;
const HISTORY_VIEW_MS = 12 * HOUR;
const INITIAL_SCALE_MS = 24 * HOUR;
const PLOT_WINDOW_MS = 6 * HISTORY_VIEW_MS;
const SCALE_TRANSITION_MS = 240;
const GRID_FRACTIONS = [0, 0.25, 0.5, 0.75];
const PLOT_TOP = 13;

type HistoryReading = StationHistory["readings"][number];
type Sample = { time: number; hour: number; reading: HistoryReading };
type HourlyValue = { time: number; observedAt: number; value: number };
type ChartPoint = { time: number; observedAt?: number; value: number };
type HistoryGap = [ChartPoint, ChartPoint];
type Window = { start: number; end: number };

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
  return time - (date.getMinutes() * 60 + date.getSeconds()) * 1000 - date.getMilliseconds();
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

function pointsInPlot(points: HourlyValue[], { start, end }: Window) {
  let before: HourlyValue | undefined;
  const visible: HourlyValue[] = [];
  // Keep a neighbor on either side so a gap can span the edge of the plot.
  for (const point of points) {
    if (point.time < start) {
      before = point;
      continue;
    }
    visible.push(point);
    if (point.time > end) break;
  }
  return before ? [before, ...visible] : visible;
}

function convertSeries(
  lines: HistorySeries,
  convert: (value: number) => number | null,
  { start, end }: Window
) {
  return lines.map(({ key, points }) => {
    const chartPoints: ChartPoint[] = [];
    const gaps: HistoryGap[] = [];
    for (const point of points) {
      const value = convert(point.value);
      if (value == null) continue;
      const previous = chartPoints.at(-1);
      const current = { ...point, value };
      if (previous && current.time - previous.time > HOUR) gaps.push([previous, current]);
      chartPoints.push(current);
    }
    // Endpoints without an observation time extend the line and get dash labels.
    const first = chartPoints[0];
    if (first && start <= end && start < first.time) {
      const leading = { time: start, value: first.value };
      chartPoints.unshift(leading);
      gaps.unshift([leading, first]);
    }
    const last = chartPoints.at(-1);
    if (last && last.time < end) {
      const trailing = { time: end, value: last.value };
      chartPoints.push(trailing);
      gaps.push([last, trailing]);
    }
    return { key, points: chartPoints, gaps };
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

function historyScale(
  lines: HistorySeries,
  directions: HourlyValue[],
  periods: HourlyValue[],
  scaleStart: number,
  annotationStart: number
) {
  // Keep the scale independent of the moving plot buffer.
  let maximum = 0;
  for (const { points } of lines) {
    // The last value can still be visible when its reading is outside the scale window.
    maximum = Math.max(maximum, points.at(-1)?.value ?? 0);
    for (const { time, value } of points) {
      if (time >= scaleStart) maximum = Math.max(maximum, value);
    }
  }

  return {
    maximum,
    showDirection: directions.some(({ time }) => time >= annotationStart),
    showPeriod: periods.some(({ time }) => time >= annotationStart),
  };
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

function historyScrollDistance(scroller: HTMLDivElement) {
  const max = scroller.scrollWidth - scroller.clientWidth;
  return Math.max(0, Math.min(max, max - scroller.scrollLeft));
}

function scrollToHistoryDistance(scroller: HTMLDivElement, distance: number) {
  const left = Math.max(0, scroller.scrollWidth - scroller.clientWidth - distance);
  if (Math.abs(scroller.scrollLeft - left) > 0.5) {
    scroller.scrollTo({ left, behavior: "instant" });
  }
}

function historyDays({ start, end }: Window, timelineWidth: number, pixelsPerMs: number) {
  const days = [];
  const newestTickX = timelineWidth - chartRightInset;
  let left = 0;
  for (let time = start; time <= end;) {
    const midnight = nextMidnight(time);
    const right = midnight <= end ? newestTickX - (end - midnight) * pixelsPerMs : timelineWidth;
    days.push({ time, width: right - left });
    left = right;
    time = midnight;
  }
  return days;
}

function HistoryDates({ days }: { days: ReturnType<typeof historyDays> }) {
  return (
    <div data-slot="history-dates" className="flex h-5 text-xs leading-4 text-muted-foreground">
      {/* Each day bounds its sticky label so the next date pushes it off the left edge. */}
      {days.map(({ time, width }, index) => {
        const last = index === days.length - 1;
        return (
          <div key={time} className="shrink-0 not-last:pr-2" style={{ width }}>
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
}

type HistoryTimelineProps = {
  children: ReactNode;
  scroller: HTMLDivElement | null;
  width: number | undefined;
  pixelsPerMs: number;
  newestTime: number;
};

class HistoryTimeline extends Component<HistoryTimelineProps> {
  getSnapshotBeforeUpdate(previous: HistoryTimelineProps) {
    const { scroller, width, pixelsPerMs, newestTime } = this.props;
    if (
      !scroller ||
      width == null ||
      previous.width == null ||
      width <= previous.width ||
      pixelsPerMs !== previous.pixelsPerMs ||
      newestTime !== previous.newestTime
    ) {
      return null;
    }
    // Older pages grow the left side. Capture the live offset before the DOM changes.
    return historyScrollDistance(scroller);
  }

  componentDidUpdate(_previous: HistoryTimelineProps, _state: unknown, distance: number | null) {
    const { scroller } = this.props;
    if (scroller && distance != null) scrollToHistoryDistance(scroller, distance);
  }

  render() {
    const { width, children } = this.props;
    return (
      <div dir="ltr" className="row-span-full grid grid-rows-subgrid" style={{ width }}>
        {children}
      </div>
    );
  }
}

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
  labelEvery,
}: {
  isWave: boolean;
  lines: ReturnType<typeof convertSeries>;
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
  const oldestX = xScale(oldestTime);
  const timeY = baseline + timeOffset;
  const periodY = timeY - 15;

  return (
    <g data-history-axes className="text-[0.6875rem] text-foreground tabular-nums">
      <g fill="var(--muted-foreground)" textAnchor="end">
        {showPeriod && (
          <text x={oldestX - chartTimePadding.left - 6} y={periodY}>
            s
          </text>
        )}
        <text x={oldestX - chartTimePadding.left - 6} y={timeY}>
          hour
        </text>
      </g>
      {hours.map((time, index) => {
        const x = xScale(time);
        const hour = new Date(time).getHours();
        const direction = directionByHour.get(time);
        const period = periodByHour.get(time);
        const isLoadedHour = time >= dataStart;
        const showLabel = (hours.length - 1 - index) % labelEvery === 0;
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
                const y = plotValue == null ? undefined : yScale(plotValue);
                let labelPosition = y;
                if (isGust && value == null) {
                  const speedValue =
                    speed?.values.get(time)?.value ?? (speed && gapValueAt(speed.gaps, time));
                  // Keep missing gust labels above the wind-speed fill.
                  if (speedValue != null && (plotValue == null || speedValue > plotValue)) {
                    labelPosition = yScale(speedValue);
                  }
                }
                const labelY =
                  labelPosition == null
                    ? baseline - (isGust ? 18 : 5)
                    : labelPosition + (key === "speed" ? 15 : -9);
                return (
                  <g key={key}>
                    <title>
                      {chartConfig[key].label}
                      {observedAt == null
                        ? " not reported"
                        : ` · ${observationTimeFormat.format(observedAt)}`}
                    </title>
                    {value != null && y != null && (
                      <circle
                        cx={x}
                        cy={y}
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

function useAnimatedYMax(target: number, unit: string) {
  const [displayed, setDisplayed] = useState({ maximum: target, unit });
  const current = useRef(displayed);

  useLayoutEffect(() => {
    const from = current.current;
    if (from.maximum === target && from.unit === unit) return;

    function update(maximum: number) {
      const next = { maximum, unit };
      current.current = next;
      setDisplayed(next);
    }

    if (from.unit !== unit || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      update(target);
      return;
    }

    const start = performance.now();
    let frame = requestAnimationFrame(function animate(now) {
      const progress = Math.min(1, Math.max(0, (now - start) / SCALE_TRANSITION_MS));
      if (progress >= 1) {
        update(target);
        return;
      }
      const eased = 1 - (1 - progress) ** 3;
      update(from.maximum + (target - from.maximum) * eased);
      frame = requestAnimationFrame(animate);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, unit]);

  return displayed.unit === unit ? displayed.maximum : target;
}

function HistoryChart({
  title,
  lines,
  hours,
  midnights,
  directions,
  periods,
  scale,
  window,
  units,
  oldestTime,
  dataStart,
  newestTime,
  pixelsPerMs,
  labelEvery,
}: {
  title: "Wind" | "Waves";
  lines: HistorySeries;
  hours: number[];
  midnights: number[];
  directions: HourlyValue[];
  periods: HourlyValue[];
  scale: ReturnType<typeof historyScale>;
  window: Window;
  units: ChipUnits;
  oldestTime: number;
  dataStart: number;
  newestTime: number;
  pixelsPerMs: number;
  labelEvery: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const clipId = useId();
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
  const yMax = useAnimatedYMax(Math.max(isWave ? 1 : 5, convertedMaximum ?? 0) * 1.15, unit);
  const timeOffset = (showDirection ? 39 : 29) + (showPeriod ? 15 : 0);
  const converted = useMemo(
    () =>
      convertSeries(
        lines,
        (value) =>
          isWave
            ? convertWaveHeight(value, units.waveHeight)
            : convertWindSpeed(value, units.windSpeed),
        { start: Math.max(window.start, dataStart), end: window.end }
      ),
    [lines, isWave, units.waveHeight, units.windSpeed, window.start, window.end, dataStart]
  );

  const width = chartGutters + PLOT_WINDOW_MS * pixelsPerMs;
  const right = width - chartRightMargin;
  const baseline = height - timeOffset - 4;
  const xScale = (time: number) => width - chartRightInset - (window.end - time) * pixelsPerMs;
  const yScale = (value: number) => baseline - (value / yMax) * (baseline - PLOT_TOP);
  const paths = converted.flatMap(({ key, points }) => {
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last) return [];
    const line =
      "M" + points.map(({ time, value }) => `${xScale(time)},${yScale(value)}`).join("L");
    const area = `${line}L${xScale(last.time)},${baseline}L${xScale(first.time)},${baseline}Z`;
    return [{ key, line, area }];
  });

  return (
    <div ref={container} className="relative h-62 overflow-hidden min-[360px]:h-68">
      {height > 0 && (
        <svg
          data-slot="chart"
          className="absolute top-0 overflow-visible"
          style={{ right: (newestTime - window.end) * pixelsPerMs }}
          width={width}
          height={height}
          role="img"
          aria-label={`${title} chart, latest readings by hour (${unit})`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={chartLeftMargin}
                y={PLOT_TOP}
                width={right - chartLeftMargin}
                height={baseline - PLOT_TOP}
              />
            </clipPath>
          </defs>
          {GRID_FRACTIONS.map((fraction) => {
            const y = baseline - fraction * (baseline - PLOT_TOP);
            return (
              <line
                key={fraction}
                x1={chartLeftMargin}
                x2={right}
                y1={y}
                y2={y}
                className="stroke-border/50"
              />
            );
          })}
          {midnights.map((time) => (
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
            x1={chartLeftMargin}
            x2={right}
            y1={baseline}
            y2={baseline}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.6}
          />
          <HistoryAnnotations
            isWave={isWave}
            lines={converted}
            hours={hours}
            directions={directions}
            periods={periods}
            showDirection={showDirection}
            showPeriod={showPeriod}
            baseline={baseline}
            xScale={xScale}
            yScale={yScale}
            timeOffset={timeOffset}
            oldestTime={oldestTime}
            dataStart={dataStart}
            labelEvery={labelEvery}
          />
        </svg>
      )}
    </div>
  );
}

export default function StationHistoryCharts({
  history,
  showWind,
  showWaves,
  units,
  onLoadOlder,
}: {
  history: StationHistory;
  showWind: boolean;
  showWaves: boolean;
  units: ChipUnits;
  onLoadOlder?: () => void;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollOffset = useRef(0);
  const previousViewPixels = useRef<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [visiblePage, setVisiblePage] = useState(0);
  const dataStart = startOfHour(Date.parse(history.start));
  const [initialDataStart] = useState(dataStart);
  const viewPixels = Math.max(1, viewportWidth - chartRightInset);
  const pixelsPerMs = viewPixels / HISTORY_VIEW_MS;
  const { windLines, waveLines, windDirections, waveDirections, wavePeriods, window } =
    useMemo(() => {
      const samples = history.readings.flatMap((reading) => {
        const time = Date.parse(reading.timestamp);
        return Number.isFinite(time) ? [{ time, hour: startOfHour(time), reading }] : [];
      });
      const windLines = showWind ? plotSeries(samples, ["speed", "gust"]) : [];
      const waveLines = showWaves ? plotSeries(samples, ["height"]) : [];
      const windDirections = windLines.length ? hourlyValues(samples, (r) => r.windDirDeg) : [];
      const waveDirections = waveLines.length ? hourlyValues(samples, (r) => r.waveDirDeg) : [];
      const wavePeriods = waveLines.length ? hourlyValues(samples, (r) => r.wavePeriodS) : [];
      const latestHour = Math.max(
        ...[...windLines, ...waveLines].map(({ points }) => points.at(-1)?.time ?? -Infinity),
        windDirections.at(-1)?.time ?? -Infinity,
        waveDirections.at(-1)?.time ?? -Infinity,
        wavePeriods.at(-1)?.time ?? -Infinity
      );
      const end = latestHour === -Infinity ? startOfHour(Date.parse(history.end)) : latestHour;
      const start = Math.min(dataStart, end - 2 * HISTORY_VIEW_MS);
      return {
        windLines,
        waveLines,
        windDirections,
        waveDirections,
        wavePeriods,
        window: { start, end },
      };
    }, [history, showWind, showWaves, dataStart]);
  const hasCharts = windLines.length > 0 || waveLines.length > 0;
  // Start with the recent readings and include older readings as they come into view.
  const [scaleStart, setScaleStart] = useState(() =>
    Math.max(dataStart, window.end - INITIAL_SCALE_MS)
  );
  const scaleFrom = window.end >= scaleStart ? scaleStart : dataStart;
  const annotationStart = Math.min(initialDataStart, scaleFrom);
  const windScale = useMemo(
    () => historyScale(windLines, windDirections, [], scaleFrom, annotationStart),
    [windLines, windDirections, scaleFrom, annotationStart]
  );
  const waveScale = useMemo(
    () => historyScale(waveLines, waveDirections, wavePeriods, scaleFrom, annotationStart),
    [waveLines, waveDirections, wavePeriods, scaleFrom, annotationStart]
  );
  const scaleThreshold = (window.end - scaleStart) * pixelsPerMs - viewPixels;
  const timelineWidth = Math.ceil(chartGutters + (window.end - window.start) * pixelsPerMs);
  const days = useMemo(
    () => historyDays(window, timelineWidth, pixelsPerMs),
    [window, timelineWidth, pixelsPerMs]
  );
  const plotPage = Math.max(0, visiblePage - 2);
  const plotEnd = window.end - plotPage * HISTORY_VIEW_MS;
  const plotWindow = { start: plotEnd - PLOT_WINDOW_MS, end: plotEnd };

  const inBuffer = ({ time }: { time: number }) =>
    time >= plotWindow.start && time <= plotWindow.end;
  const plotStart = Math.max(plotWindow.start, window.start);
  const hours: number[] = [];
  for (let time = plotWindow.end; time >= plotStart; time -= HOUR) {
    hours.push(time);
  }
  hours.reverse();
  const midnights: number[] = [];
  for (let time = nextMidnight(plotStart - 1); time <= plotWindow.end; time = nextMidnight(time)) {
    midnights.push(time);
  }
  const labelEvery = Math.ceil(24 / (HOUR * pixelsPerMs));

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
    if (!scroller) return;
    const previous = previousViewPixels.current ?? viewPixels;
    previousViewPixels.current = viewPixels;
    const distance = Math.min(
      scroller.scrollWidth - scroller.clientWidth,
      (scrollOffset.current * viewPixels) / previous
    );
    scrollOffset.current = distance;
    setVisiblePage(Math.floor(distance / viewPixels));
    scrollToHistoryDistance(scroller, distance);
  }, [scroller, viewPixels]);

  useEffect(() => {
    // The readings are already drawable. Update the scale on arrival if scrolling
    // has reached the previous data boundary, even if no further scroll event fires.
    if (!scroller || dataStart >= scaleStart) return;
    const frame = requestAnimationFrame(() => {
      if (historyScrollDistance(scroller) >= scaleThreshold) setScaleStart(dataStart);
    });
    return () => cancelAnimationFrame(frame);
  }, [scroller, dataStart, scaleStart, scaleThreshold]);

  useEffect(() => {
    if (!scroller || !history.nextBefore || !onLoadOlder) return;
    // A fling can reach the old end before the next page is ready.
    const distance = historyScrollDistance(scroller);
    const remaining = scroller.scrollWidth - scroller.clientWidth - distance;
    if (distance > 0 && remaining <= 2 * viewPixels) onLoadOlder();
  }, [scroller, history.nextBefore, onLoadOlder, viewPixels]);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const source = event.currentTarget;
    const maxScroll = source.scrollWidth - source.clientWidth;
    const distance = historyScrollDistance(source);
    const previous = scrollOffset.current;
    if (Math.abs(previous - distance) < 1) return;
    scrollOffset.current = distance;
    setVisiblePage(Math.floor(distance / viewPixels));

    if (distance > previous && distance >= scaleThreshold && dataStart < scaleStart) {
      setScaleStart(dataStart);
    }
    if (distance > previous && history.nextBefore && maxScroll - distance <= 2 * viewPixels) {
      onLoadOlder?.();
    }
  }

  const charts = [
    {
      title: "Wind" as const,
      shown: showWind,
      lines: windLines,
      directions: windDirections,
      periods: [],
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
          <HistoryTimeline
            scroller={scroller}
            width={hasCharts ? timelineWidth : undefined}
            pixelsPerMs={pixelsPerMs}
            newestTime={window.end}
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
                        <HistoryDates days={days} />
                        <HistoryChart
                          title={title}
                          lines={lines.map(({ key, points }) => ({
                            key,
                            points: pointsInPlot(points, plotWindow),
                          }))}
                          hours={hours}
                          midnights={midnights}
                          directions={directions.filter(inBuffer)}
                          periods={periods.filter(inBuffer)}
                          scale={scale}
                          window={plotWindow}
                          units={units}
                          oldestTime={window.start}
                          dataStart={dataStart}
                          newestTime={window.end}
                          pixelsPerMs={pixelsPerMs}
                          labelEvery={labelEvery}
                        />
                      </>
                    )}
                  </section>
                )
            )}
          </HistoryTimeline>
        </div>
      </div>
      {!hasCharts && history.nextBefore && onLoadOlder && (
        <Button type="button" size="sm" onClick={onLoadOlder}>
          Load older readings
        </Button>
      )}
    </div>
  );
}
