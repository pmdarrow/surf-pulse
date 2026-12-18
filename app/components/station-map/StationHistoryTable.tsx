import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  convertTemperature,
  convertWaveHeight,
  convertWindSpeed,
  formatDegrees,
  clockOptions,
  formatDir,
} from "@/lib/formatting";
import {
  TEMPERATURE_LABELS,
  WAVE_HEIGHT_LABELS,
  WIND_SPEED_LABELS,
  type TimeFormat,
  type UserPreferences,
} from "@/lib/preferences";
import { missedReportTimes, type ReportingSchedule } from "@/lib/missed-reports";
import { historyRangeAt, type HistoryRange } from "@/lib/station-history-range";
import { cn } from "@/lib/utils";
import { localDate } from "@/lib/view-date";
import type { StationHistory } from "@/routes/station-history";
import { BLUE_PILL_FILL, PERIOD_PILL_FILL, WIND_PILL_FILL } from "./scales";

type Reading = StationHistory["readings"][number];

/** The fewest missed rows in a row that take turns between two ambers. */
const MIN_STRIPED_MISSED_RUN = 3;

type RowContent =
  | { reading: Reading; missed?: undefined }
  /** No report came when one was due. */
  | { reading?: undefined; missed: true };

interface Column {
  key: string;
  label: string;
  /** Background of the pill around the value, for the headline reading of a group. */
  pill?: string;
  bold?: boolean;
  /** Can be the group's headline reading: the first of these the station reports. */
  headline?: boolean;
  /** Directions are text; every other column is a number and lines up on the right. */
  text?: boolean;
  has: (reading: Reading) => boolean;
  render: (reading: Reading) => ReactNode;
  /**
   * About the widest value the column will hold. The column keeps room for it from the
   * start, so it doesn't widen when earlier readings with longer values load in.
   */
  widest: ReactNode;
}

interface Group {
  key: string;
  label: string;
  /** Shown once beside the group's name, in place of a unit under every column. */
  unit: string;
  /** The colour of the group's reading, shared with the pills in its rows. */
  tint: string;
  columns: Column[];
}

/**
 * Stations report different readings, so a group's headline is the first of its headline
 * columns the station has, drawn bold in a pill of the group's colour. A buoy with no
 * significant period, say, leads with its mean or peak period instead.
 */
export function withHeadline(group: Group): Group {
  const index = group.columns.findIndex((column) => column.headline);
  return {
    ...group,
    columns: group.columns.map((column, at) =>
      at === index ? { ...column, pill: group.tint, bold: true } : column
    ),
  };
}

/**
 * Times and days in one time zone. A page drawn on the server names the zone, so the
 * server and the browser show the same times; the server's own clock is on UTC.
 */
function zoneFormats(timeZone: string | undefined, timeFormat: TimeFormat) {
  const zone = timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    // A fixed locale keeps times in the same "5:05 PM" or "17:05" form as the rest of the app.
    time: new Intl.DateTimeFormat("en-US", { ...clockOptions(timeFormat), timeZone: zone }),
    day: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: zone,
    }),
    dayKey: (time: number) => localDate(time, zone),
  };
}

const fixed = (value: number | null, digits = 1) => (value === null ? null : value.toFixed(digits));

function Direction({ degrees }: { degrees: number | null }) {
  if (degrees === null) return null;
  return (
    <span className="flex flex-col items-start leading-[1.15]">
      <span className="text-compact font-medium">{formatDir(degrees)}</span>
      <span className="text-2xs text-muted-foreground">{formatDegrees(degrees)}</span>
    </span>
  );
}

/** How much of its group's colour a pill in the rows takes, mixed with the card. */
function pillStrength(pill: string) {
  if (pill === BLUE_PILL_FILL) return 40;
  if (pill === WIND_PILL_FILL) return 85;
  return 55;
}

/** A reading as it shows in its cell, in a pill for the headline reading of a group. */
function CellValue({ column, value }: { column: Column; value: ReactNode }) {
  if (value === null) return <span className="text-muted-foreground/60">–</span>;
  if (!column.pill) return value;
  return (
    <span
      className="-mr-1.5 inline-block rounded-md px-1.5 py-0.5"
      // A paler shade of the group's colour than the reading cards and header chips use, so a
      // column of them doesn't crowd the table. Each colour is toned to look about as light as
      // the others: the waves blue is the strongest, the wind purple the faintest.
      style={{
        background: `color-mix(in srgb, ${column.pill} ${pillStrength(column.pill)}%, var(--card))`,
      }}
    >
      {value}
    </span>
  );
}

/** Holds a cell's width open for a sample value without showing it. */
const sizer = "invisible block h-0 overflow-hidden text-sm";

function tableGroups(units: UserPreferences): Group[] {
  const wind = (value: number | null) => fixed(convertWindSpeed(value, units.windSpeed));
  const height = (value: number | null) => fixed(convertWaveHeight(value, units.waveHeight));
  const temperature = (value: number | null) => fixed(convertTemperature(value, units.temperature));
  const windUnit = WIND_SPEED_LABELS[units.windSpeed];
  const heightUnit = WAVE_HEIGHT_LABELS[units.waveHeight];
  const temperatureUnit = TEMPERATURE_LABELS[units.temperature];
  return [
    {
      key: "wind",
      label: "Wind",
      unit: windUnit,
      tint: WIND_PILL_FILL,
      columns: [
        {
          key: "speed",
          label: "Spd",
          headline: true,
          has: (r) => r.windSpeedKmh !== null,
          render: (r) => wind(r.windSpeedKmh),
          widest: "88.8",
        },
        {
          key: "gust",
          label: "Gust",
          headline: true,
          has: (r) => r.windGustKmh !== null,
          render: (r) => wind(r.windGustKmh),
          widest: "88.8",
        },
        {
          key: "windDir",
          label: "Dir",
          text: true,
          has: (r) => r.windDirDeg !== null,
          render: (r) => <Direction degrees={r.windDirDeg} />,
          // W is the widest letter.
          widest: <Direction degrees={293} />,
        },
      ],
    },
    {
      key: "waves",
      label: "Waves",
      unit: heightUnit,
      tint: BLUE_PILL_FILL,
      columns: [
        {
          key: "sig",
          label: "Sig",
          headline: true,
          has: (r) => r.sigWaveHeightM !== null,
          render: (r) => height(r.sigWaveHeightM),
          widest: "88.8",
        },
        {
          key: "max",
          label: "Max",
          headline: true,
          has: (r) => r.maxWaveHeightM !== null,
          render: (r) => height(r.maxWaveHeightM),
          widest: "88.8",
        },
        {
          key: "mean",
          label: "Mean",
          headline: true,
          has: (r) => r.meanWaveHeightM !== null,
          render: (r) => height(r.meanWaveHeightM),
          widest: "88.8",
        },
        {
          key: "waveDir",
          label: "Dir",
          text: true,
          has: (r) => r.waveDirDeg !== null,
          render: (r) => <Direction degrees={r.waveDirDeg} />,
          widest: <Direction degrees={293} />,
        },
      ],
    },
    {
      key: "period",
      label: "Period",
      unit: "s",
      tint: PERIOD_PILL_FILL,
      columns: [
        {
          key: "sigPeriod",
          label: "Sig",
          headline: true,
          has: (r) => r.sigWavePeriodS !== null,
          render: (r) => fixed(r.sigWavePeriodS),
          widest: "88.8",
        },
        {
          key: "peakPeriod",
          label: "Peak",
          headline: true,
          has: (r) => r.peakWavePeriodS !== null,
          render: (r) => fixed(r.peakWavePeriodS),
          widest: "88.8",
        },
        {
          key: "maxPeriod",
          label: "Max",
          headline: true,
          has: (r) => r.maxWavePeriodS !== null,
          render: (r) => fixed(r.maxWavePeriodS),
          widest: "88.8",
        },
        {
          key: "meanPeriod",
          label: "Mean",
          headline: true,
          has: (r) => r.meanWavePeriodS !== null,
          render: (r) => fixed(r.meanWavePeriodS),
          widest: "88.8",
        },
      ],
    },
    {
      key: "temperature",
      label: "Temp",
      unit: temperatureUnit,
      tint: "var(--muted)",
      columns: [
        {
          key: "air",
          label: "Air",
          has: (r) => r.airTempC !== null,
          render: (r) => temperature(r.airTempC),
          widest: "88.8",
        },
        {
          key: "sea",
          label: "Sea",
          has: (r) => r.seaTempC !== null,
          render: (r) => temperature(r.seaTempC),
          widest: "88.8",
        },
      ],
    },
  ];
}

const headCell =
  "border-b border-b-border bg-card px-2.5 text-left text-compact font-medium whitespace-nowrap text-muted-foreground";
// Colour each side on its own: a shared border colour would also tint the line under the cell.
const groupEdge = "border-l border-l-border/70";
// The time column carries its own right edge, so the first group needs no left edge.
const timeEdge = "border-r border-r-border/70";
// Header cells stick one by one, which Safari handles more reliably than a sticky <thead>.
// Safari can pin them a pixel low, letting rows show above them, so they pin a pixel
// higher than the top. In the home-screen app they pin below the status bar strip instead.
// The shadow fills any hairline seam between the two header rows.
const stickyFirst = "sticky top-[calc(var(--sticky-inset,0px)-1px)] z-20";
const stickyTop = `${stickyFirst} shadow-[0_1px_0_0_var(--card)]`;
// The second header row and the day under it pin below the first, which is shorter in a sheet.
const stickySecond = (fill: boolean) =>
  cn(
    "sticky z-20",
    fill
      ? "top-[calc(var(--sticky-inset,0px)+2.375rem-1px)]"
      : "top-[calc(var(--sticky-inset,0px)+2rem-1px)]"
  );
const filler = "hidden w-full p-0 md:table-cell";
const dayCell =
  "border-y border-y-border bg-muted p-0 text-left text-xs font-semibold text-muted-foreground";
const dayLabel = "left-0 inline-block pr-4 pl-[var(--history-gutter,1rem)]";

/**
 * Readings as a table, newest first, with a divider at each change of day.
 * Earlier readings load as the end of the table comes into view.
 */
export default function StationHistoryTable({
  history,
  olderPages,
  units,
  fill = false,
  timeZone,
  schedule,
  onLoadOlder,
}: {
  history: StationHistory;
  olderPages: StationHistory[];
  units: UserPreferences;
  /** Part of a page: the header and day stay in view while scrolling. */
  fill?: boolean;
  /** The zone times show in. The browser's own zone when left out. */
  timeZone?: string;
  /** When the station reports, so the reports it missed get a row of their own. */
  schedule?: ReportingSchedule | null;
  onLoadOlder?: (range: HistoryRange) => void;
}) {
  const sentinel = useRef<HTMLTableRowElement>(null);
  const table = useRef<HTMLTableElement>(null);
  /** The day of the rows at the top of the screen, while the table scrolls with the page. */
  const [topDay, setTopDay] = useState<number | null>(null);

  const formats = useMemo(
    () => zoneFormats(timeZone, units.timeFormat),
    [timeZone, units.timeFormat]
  );
  const { rows, olderRange } = useMemo(() => {
    const initialStart = Date.parse(history.start);
    // Show the unbroken run of pages behind the first one, even if pages arrive out of order.
    let start = initialStart;
    const pages = [...olderPages].sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
    for (const page of pages) {
      if (Date.parse(page.end) >= start) start = Math.min(start, Date.parse(page.start));
    }
    const byTime = new Map<number, Reading>();
    for (const reading of [...pages.flatMap((page) => page.readings), ...history.readings]) {
      const time = Date.parse(reading.timestamp);
      if (Number.isFinite(time) && time >= start) byTime.set(time, reading);
    }
    const readingTimes = [...byTime.keys()].sort((a, b) => a - b);
    const oldest = Date.parse(history.oldest ?? "");
    const missed = missedReportTimes(
      readingTimes,
      schedule,
      Number.isFinite(oldest) ? Math.max(start, oldest) : start,
      Date.parse(history.end)
    );
    // Every reading and every missed report gets its own row, newest first, so each
    // time is where you'd expect to find it.
    const content: (RowContent & { time: number })[] = [
      ...readingTimes.map((time) => ({ time, reading: byTime.get(time)! })),
      ...missed.map((time) => ({ time, missed: true as const })),
    ].sort((a, b) => b.time - a.time);
    const rows: (RowContent & {
      time: number;
      day: string;
      newDay: boolean;
      striped: boolean;
    })[] = [];
    // Whether the last row was on a striped turn, counting every row, missed or not.
    let shaded = false;
    for (const row of content) {
      const day = formats.dayKey(row.time);
      const previous = rows.at(-1);
      // A divider goes above the first reading of each day.
      const newDay = !previous || previous.day !== day;
      // Stripes start afresh under each day, so its first reading is always plain.
      shaded = !newDay && !shaded;
      // Missed rows take turns between their two ambers among themselves instead, starting
      // afresh with each run of them (see below).
      const striped = row.missed ? !newDay && !!previous?.missed && !previous.striped : shaded;
      rows.push({ ...row, day, newDay, striped });
    }
    // Only a long run of missed rows needs its rows told apart. A shorter one stays all the
    // paler amber, so a lone gap or two look alike wherever they fall.
    for (let index = 0; index < rows.length;) {
      let end = index;
      while (rows[end]?.missed && (end === index || !rows[end].newDay)) end++;
      if (end === index) {
        index++;
        continue;
      }
      if (end - index < MIN_STRIPED_MISSED_RUN) {
        for (let row = index; row < end; row++) rows[row].striped = false;
      }
      index = end;
    }
    const next = historyRangeAt(start - 1, initialStart, oldest);
    return { rows, olderRange: next && Date.parse(next.start) < start ? next : null };
  }, [history, olderPages, formats, schedule]);

  const groups = useMemo(
    () =>
      tableGroups(units)
        .map((group) => ({
          ...group,
          columns: group.columns.filter((column) =>
            rows.some(({ reading }) => reading && column.has(reading))
          ),
        }))
        .filter((group) => group.columns.length > 0)
        .map(withHeadline),
    [units, rows]
  );
  // The time column, the readings, and the empty column that takes up spare width.
  const columnCount = 2 + groups.reduce((count, group) => count + group.columns.length, 0);

  useEffect(() => {
    const row = sentinel.current;
    if (!row || !olderRange || !onLoadOlder) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadOlder(olderRange);
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(row);
    return () => observer.disconnect();
  }, [olderRange, onLoadOlder]);

  useEffect(() => {
    const element = table.current;
    if (!fill || !element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      // The last divider to have passed under the header names the day on show.
      // Measure a pinned cell: the header's own box scrolls away with the page.
      const pinned = element.tHead?.rows[element.tHead.rows.length - 1]?.cells[0];
      const line = (pinned?.getBoundingClientRect().bottom ?? 0) + 1;
      let current: number | null = null;
      for (const divider of element.querySelectorAll<HTMLElement>("[data-day-time]")) {
        if (divider.getBoundingClientRect().top > line) break;
        current = Number(divider.dataset.dayTime);
      }
      setTopDay(current);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [fill, rows]);

  // A day's name stays in view as the table scrolls sideways in a sheet. On a phone the
  // page scrolls instead, Safari stops pinning short of its toolbar, and the header names
  // the day.
  const flowLabel = cn(dayLabel, fill ? "md:sticky" : "sticky");

  if (!rows.some(({ reading }) => reading)) {
    return (
      <p
        className={cn(
          "rounded-xl bg-secondary px-3 py-4 text-sm text-muted-foreground",
          // On a page the note sits in the card the way a chart's does.
          fill ? "mx-[var(--history-gutter,1rem)] my-3" : "mx-4"
        )}
      >
        No readings.
      </p>
    );
  }

  return (
    <div className="relative">
      {/* The table scrolls with whatever holds it: the sheet's own scroll area, or the
          page. So the header pins to that, and nothing scrolls in between. */}
      <div
        className="scrollbar-none [&::-webkit-scrollbar]:hidden"
        role="region"
        aria-label="Station readings table"
        tabIndex={0}
      >
        {/* On a phone a narrow table's columns spread to fill the screen. On wider screens
            they keep their natural width and an empty last column takes up the slack, so
            the stripes and lines still run to the edge. */}
        <table
          ref={table}
          className="w-max min-w-full border-separate border-spacing-0 text-sm tabular-nums"
        >
          <thead>
            {/* On a page the header starts as far below the card's top line as a chart's
                heading does. The space sits inside the cells, so the column lines reach
                that line. */}
            <tr className={fill ? "h-[2.375rem]" : "h-8"}>
              <th
                rowSpan={2}
                scope="col"
                className={cn(
                  headCell,
                  timeEdge,
                  "pb-2 pl-[var(--history-gutter,1rem)] align-bottom",
                  stickyFirst
                )}
              >
                Time
                {/* The longest time, so the column doesn't widen at 10 o'clock. */}
                <span aria-hidden className={cn(sizer, "font-mono font-medium")}>
                  12:00 AM
                </span>
              </th>
              {groups.map((group, groupIndex) => (
                <th
                  key={group.key}
                  colSpan={group.columns.length}
                  scope="colgroup"
                  className={cn(
                    headCell,
                    groupIndex > 0 && groupEdge,
                    "border-b-0 text-foreground",
                    fill ? "h-[2.375rem] pt-3.5" : "h-8 pt-2",
                    stickyTop
                  )}
                >
                  {/* The chip takes the colour of the group's pills in the rows below. */}
                  <span
                    className="-ml-1.5 inline-flex items-baseline gap-1 rounded-full px-2 py-0.5 font-semibold"
                    style={{ background: group.tint }}
                  >
                    {group.label}
                    <span className="text-2xs font-medium text-muted-foreground">{group.unit}</span>
                  </span>
                </th>
              ))}
              <th rowSpan={2} aria-hidden className={cn(headCell, filler, stickyFirst)} />
            </tr>
            <tr className="h-7">
              {groups.flatMap((group, groupIndex) =>
                group.columns.map((column, index) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      headCell,
                      index === 0 && groupIndex > 0 && groupEdge,
                      !column.text && "text-right",
                      "pb-2 align-bottom",
                      stickySecond(fill)
                    )}
                  >
                    {column.label}
                    <span
                      aria-hidden
                      className={cn(sizer, column.bold ? "font-semibold" : "font-normal")}
                    >
                      <CellValue column={column} value={column.widest} />
                    </span>
                  </th>
                ))
              )}
            </tr>
            {fill && (
              <tr className="h-7 md:hidden">
                <th
                  colSpan={columnCount}
                  className={cn(
                    dayCell,
                    "sticky top-[calc(var(--sticky-inset,0px)+4.125rem-1px)] z-20 border-t-0"
                  )}
                >
                  <span className={cn(dayLabel, "sticky")}>
                    {formats.day.format(topDay ?? rows[0].time)}
                  </span>
                </th>
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map(({ time, reading, missed, day, newDay, striped }, rowIndex) => {
              // Missed rows show the row's stripes through their cells.
              const zebra = missed ? "bg-transparent" : striped ? "bg-zebra" : "bg-card";
              return [
                newDay && (
                  <tr
                    key={`day-${day}`}
                    data-day-time={time}
                    // On a phone the header already names the first day.
                    className={cn("h-7", fill && rowIndex === 0 && "max-md:hidden")}
                  >
                    <th
                      colSpan={columnCount}
                      scope="rowgroup"
                      className={cn(
                        dayCell,
                        // The first day sits right under the header, whose own line is its top.
                        rowIndex === 0 && "border-t-0",
                        // In a sheet or on a wide screen the day stays pinned under the
                        // header until the next day reaches it. It pins a pixel higher, so its top line
                        // hides under the header's bottom line instead of doubling it.
                        fill
                          ? "md:sticky md:top-[calc(var(--sticky-inset,0px)+4.125rem-2px)] md:z-[15]"
                          : "sticky top-[calc(var(--sticky-inset,0px)+3.75rem-2px)] z-[15]"
                      )}
                    >
                      <span className={flowLabel}>{formats.day.format(time)}</span>
                    </th>
                  </tr>
                ),
                <tr
                  key={time}
                  // A missed row is a layer of its own, so its stripes can sit under its cells.
                  className={cn(
                    "h-10",
                    // Missed rows take turns between two ambers, as other rows do between
                    // white and the zebra colour, so a run of them still reads row by row.
                    missed && "relative isolate bg-(--missed-row)",
                    missed &&
                      (striped
                        ? "[--missed-row:var(--missing-zebra)]"
                        : "[--missed-row:var(--missing)]")
                  )}
                  data-missed={missed ? "" : undefined}
                >
                  <th
                    scope="row"
                    className={cn(
                      timeEdge,
                      "pr-2.5 pl-[var(--history-gutter,1rem)] text-left font-mono text-sm font-medium whitespace-nowrap",
                      missed && "text-muted-foreground",
                      zebra
                    )}
                  >
                    {missed && (
                      // One layer of stripes across the whole row. Painted on the row itself,
                      // the browser would repeat them inside each cell, and cells that start
                      // part way through a pixel would show them a little blurred.
                      <span
                        aria-hidden
                        className="missed-hatch pointer-events-none absolute inset-0 -z-1"
                      />
                    )}
                    {missed ? (
                      // Clears the stripes just around the digits so the time stays readable.
                      <span className="-mx-1 rounded-md bg-(--missed-row) px-1 py-0.5">
                        {formats.time.format(time)}
                      </span>
                    ) : (
                      formats.time.format(time)
                    )}
                  </th>
                  {groups.flatMap((group, groupIndex) =>
                    group.columns.map((column, index) => {
                      const value = reading && column.has(reading) ? column.render(reading) : null;
                      return (
                        <td
                          key={column.key}
                          className={cn(
                            "px-2.5 whitespace-nowrap",
                            index === 0 && groupIndex > 0 && groupEdge,
                            !column.text && "text-right",
                            column.bold && "font-semibold",
                            zebra
                          )}
                        >
                          {!missed ? (
                            <CellValue column={column} value={value} />
                          ) : (
                            groupIndex === 0 &&
                            index === 0 && <span className="sr-only">No reading</span>
                          )}
                        </td>
                      );
                    })
                  )}
                  <td aria-hidden className={cn(filler, zebra)} />
                </tr>,
              ];
            })}
            {olderRange && (
              <tr ref={sentinel} className="h-10">
                <td colSpan={columnCount} className="bg-card p-0 text-xs text-muted-foreground">
                  <span className={flowLabel}>Loading earlier readings…</span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
