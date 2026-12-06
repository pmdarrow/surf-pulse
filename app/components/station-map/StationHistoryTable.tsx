import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  convertTemperature,
  convertWaveHeight,
  convertWindSpeed,
  formatDegrees,
  formatDir,
} from "@/lib/formatting";
import {
  TEMPERATURE_LABELS,
  WAVE_HEIGHT_LABELS,
  WIND_SPEED_LABELS,
  type UserPreferences,
} from "@/lib/preferences";
import { historyRangeAt, type HistoryRange } from "@/lib/station-history-range";
import { cn } from "@/lib/utils";
import type { StationHistory } from "@/routes/station-history";
import { BLUE_PILL_FILL, PERIOD_PILL_FILL, screenTo, WIND_PILL_FILL } from "./scales";
import { SwellChevrons } from "./SwellChevrons";

type Reading = StationHistory["readings"][number];

interface Column {
  key: string;
  label: string;
  /** Background of the pill around the value, for the headline reading of a group. */
  pill?: string;
  bold?: boolean;
  /** Directions are text; every other column is a number and lines up on the right. */
  text?: boolean;
  has: (reading: Reading) => boolean;
  render: (reading: Reading) => ReactNode;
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

// A fixed locale keeps times in the same "5:05 PM" form as the rest of the app.
const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const dayKey = (time: number) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

const fixed = (value: number | null, digits = 1) => (value === null ? null : value.toFixed(digits));

function Direction({ degrees, wave }: { degrees: number | null; wave?: boolean }) {
  if (degrees === null) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {wave ? (
        <SwellChevrons deg={screenTo(degrees)} width={12} height={12} aria-hidden />
      ) : (
        <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden>
          <path
            d="M6 1 10.5 11 6 8.6 1.5 11Z"
            fill="currentColor"
            transform={`rotate(${screenTo(degrees)} 6 6)`}
          />
        </svg>
      )}
      <span className="flex flex-col items-start leading-[1.15]">
        <span className="text-[0.8125rem] font-medium">{formatDir(degrees)}</span>
        <span className="text-[0.6875rem] text-muted-foreground">{formatDegrees(degrees)}</span>
      </span>
    </span>
  );
}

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
          pill: WIND_PILL_FILL,
          bold: true,
          has: (r) => r.windSpeedKmh !== null,
          render: (r) => wind(r.windSpeedKmh),
        },
        {
          key: "gust",
          label: "Gust",
          has: (r) => r.windGustKmh !== null,
          render: (r) => wind(r.windGustKmh),
        },
        {
          key: "windDir",
          label: "Dir",
          text: true,
          has: (r) => r.windDirDeg !== null,
          render: (r) => <Direction degrees={r.windDirDeg} />,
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
          pill: BLUE_PILL_FILL,
          bold: true,
          has: (r) => r.sigWaveHeightM !== null,
          render: (r) => height(r.sigWaveHeightM),
        },
        {
          key: "max",
          label: "Max",
          has: (r) => r.maxWaveHeightM !== null,
          render: (r) => height(r.maxWaveHeightM),
        },
        {
          key: "waveDir",
          label: "Dir",
          text: true,
          has: (r) => r.waveDirDeg !== null,
          render: (r) => <Direction degrees={r.waveDirDeg} wave />,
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
          pill: PERIOD_PILL_FILL,
          bold: true,
          has: (r) => r.sigWavePeriodS !== null,
          render: (r) => fixed(r.sigWavePeriodS),
        },
        {
          key: "peakPeriod",
          label: "Peak",
          has: (r) => r.peakWavePeriodS !== null,
          render: (r) => fixed(r.peakWavePeriodS),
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
        },
        {
          key: "sea",
          label: "Sea",
          has: (r) => r.seaTempC !== null,
          render: (r) => temperature(r.seaTempC),
        },
      ],
    },
  ];
}

const headCell =
  "border-b border-b-border bg-card px-2.5 text-left text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground";
// Colour each side on its own: a shared border colour would also tint the line under the cell.
const groupEdge = "border-l border-l-border/70";
// The time column carries its own right edge, so the line stays with it when the
// readings scroll underneath. The first group then needs no left edge of its own.
const timeEdge = "border-r border-r-border/70";
// Header cells stick one by one, which Safari handles more reliably than a sticky <thead>.
// The upward shadow covers the sliver above the header where rows could show through.
// The downward one fills any hairline seam between the two header rows.
const stickyTop = "sticky top-0 z-20 shadow-[0_-6px_0_0_var(--card),0_1px_0_0_var(--card)]";
const stickySecond = "sticky top-8 z-20";
const filler = "hidden w-full p-0 md:table-cell";
// Where the table scrolls with the page (a phone), Safari stops drawing pinned cells
// short of its toolbar, and tints the toolbar with a pinned day divider that reaches it.
// So there the time column is pinned only while the page is scrolled sideways, and the
// day is shown by one extra header row instead of pinning each divider.
const pinnedTime = "left-0 z-10 group-data-[sideways]/table:sticky";
const dayCell =
  "border-b border-b-border bg-muted p-0 text-left text-xs font-semibold text-muted-foreground";
const dayLabel = "left-0 inline-block pr-4 pl-[var(--history-gutter,1rem)]";
const flowLabel = `${dayLabel} group-data-[sideways]/table:sticky`;

/**
 * Readings as a table, newest first, with a divider at each change of day.
 * Earlier readings load as the end of the table comes into view.
 */
export default function StationHistoryTable({
  history,
  olderPages,
  units,
  fill = false,
  onLoadOlder,
}: {
  history: StationHistory;
  olderPages: StationHistory[];
  units: UserPreferences;
  /** Part of a page: the header, day and time column stay in view while scrolling. */
  fill?: boolean;
  onLoadOlder?: (range: HistoryRange) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLTableRowElement>(null);
  const table = useRef<HTMLTableElement>(null);
  /** The day of the rows at the top of the screen, while the table scrolls with the page. */
  const [topDay, setTopDay] = useState<number | null>(null);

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
    const rows = [...byTime.entries()]
      .sort(([a], [b]) => b - a)
      .map(([time, reading], index, sorted) => ({
        time,
        reading,
        day: dayKey(time),
        // A divider goes above the first reading of each day.
        newDay: index === 0 || dayKey(sorted[index - 1][0]) !== dayKey(time),
      }));
    const next = historyRangeAt(start - 1, initialStart, Date.parse(history.oldest ?? ""));
    return { rows, olderRange: next && Date.parse(next.start) < start ? next : null };
  }, [history, olderPages]);

  const groups = useMemo(
    () =>
      tableGroups(units)
        .map((group) => ({
          ...group,
          columns: group.columns.filter((column) =>
            rows.some(({ reading }) => column.has(reading))
          ),
        }))
        .filter((group) => group.columns.length > 0),
    [units, rows]
  );
  // The time column, the readings, and the empty column that takes up spare width.
  const columnCount = 2 + groups.reduce((count, group) => count + group.columns.length, 0);

  useEffect(() => {
    const row = sentinel.current;
    if (!row || !olderRange || !onLoadOlder) return;
    // Watch against whatever actually scrolls: this element, or the page around it.
    const scrollsInside =
      fill &&
      scroller.current !== null &&
      getComputedStyle(scroller.current).overflowY !== "visible";
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadOlder(olderRange);
      },
      { root: scrollsInside ? scroller.current : null, rootMargin: "600px 0px" }
    );
    observer.observe(row);
    return () => observer.disconnect();
  }, [olderRange, onLoadOlder, fill]);

  useEffect(() => {
    const element = table.current;
    if (!element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const scrollsInside =
        scroller.current !== null && getComputedStyle(scroller.current).overflowY !== "visible";
      element.toggleAttribute("data-sideways", scrollsInside || window.scrollX > 0);
      if (!fill || scrollsInside) return;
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

  if (rows.length === 0) {
    return (
      <p className="mx-4 rounded-xl bg-secondary px-3 py-4 text-sm text-muted-foreground">
        No recent readings.
      </p>
    );
  }

  return (
    <div className={cn("relative", fill && "md:h-full")}>
      <div
        ref={scroller}
        className={cn(
          "scrollbar-none [&::-webkit-scrollbar]:hidden",
          // In a sheet the table scrolls sideways inside its card. On a page it scrolls
          // inside its card on wide screens, and with the page itself on a phone, where
          // the pinned header and time column then follow the page's own scrolling.
          fill ? "md:absolute md:inset-0 md:overflow-auto" : "overflow-x-auto overscroll-x-none"
        )}
        role="region"
        aria-label="Station readings table"
        tabIndex={0}
      >
        {/* Safari can pin the header cells a pixel low, letting rows show above them.
            This strip stays at the very top of the scroll area and covers that gap. */}
        {fill && (
          <div className="pointer-events-none sticky top-0 left-0 z-40 h-0" aria-hidden>
            <div className="h-0.5 bg-card" />
          </div>
        )}
        {/* On a phone a narrow table's columns spread to fill the screen. On wider screens
            they keep their natural width and an empty last column takes up the slack, so
            the stripes and lines still run to the edge. */}
        <table
          ref={table}
          className="group/table w-max min-w-full border-separate border-spacing-0 text-sm tabular-nums"
        >
          <thead>
            <tr className="h-8">
              <th
                rowSpan={2}
                scope="col"
                className={cn(
                  headCell,
                  timeEdge,
                  "sticky left-0 z-10 pb-2 pl-[var(--history-gutter,1rem)] align-bottom",
                  fill && "top-0 z-30 shadow-[0_-6px_0_0_var(--card)]"
                )}
              >
                Time
              </th>
              {groups.map((group, groupIndex) => (
                <th
                  key={group.key}
                  colSpan={group.columns.length}
                  scope="colgroup"
                  className={cn(
                    headCell,
                    groupIndex > 0 && groupEdge,
                    "h-8 border-b-0 pt-2 text-foreground",
                    fill && stickyTop
                  )}
                >
                  {/* The chip takes the colour of the group's pills in the rows below. */}
                  <span
                    className="-ml-1.5 inline-flex items-baseline gap-1 rounded-full px-2 py-0.5 font-semibold"
                    style={{ background: group.tint }}
                  >
                    {group.label}
                    <span className="text-[0.6875rem] font-medium text-muted-foreground">
                      {group.unit}
                    </span>
                  </span>
                </th>
              ))}
              <th rowSpan={2} aria-hidden className={cn(headCell, filler, fill && stickyTop)} />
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
                      fill && stickySecond
                    )}
                  >
                    {column.label}
                  </th>
                ))
              )}
            </tr>
            {fill && (
              <tr className="h-7 md:hidden">
                <th colSpan={columnCount} className={cn(dayCell, "sticky top-[3.75rem] z-20")}>
                  <span className={cn(dayLabel, "sticky")}>
                    {dayFormat.format(topDay ?? rows[0].time)}
                  </span>
                </th>
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map(({ time, reading, day, newDay }, rowIndex) => {
              const zebra = rowIndex % 2 === 1 ? "bg-[#f3fcfd]" : "bg-card";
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
                        // In its own scroll area the day stays pinned under the header
                        // until the next day reaches it.
                        fill && "md:sticky md:top-[3.75rem] md:z-[15]"
                      )}
                    >
                      <span className={flowLabel}>{dayFormat.format(time)}</span>
                    </th>
                  </tr>
                ),
                <tr key={time} className="h-10">
                  <th
                    scope="row"
                    className={cn(
                      timeEdge,
                      pinnedTime,
                      "border-b border-b-border/60 pr-2.5 pl-[var(--history-gutter,1rem)] text-left font-mono text-sm font-medium whitespace-nowrap",
                      zebra
                    )}
                  >
                    {timeFormat.format(time)}
                  </th>
                  {groups.flatMap((group, groupIndex) =>
                    group.columns.map((column, index) => {
                      const value = column.has(reading) ? column.render(reading) : null;
                      return (
                        <td
                          key={column.key}
                          className={cn(
                            "border-b border-b-border/60 px-2.5 whitespace-nowrap",
                            index === 0 && groupIndex > 0 && groupEdge,
                            !column.text && "text-right",
                            column.bold && "font-semibold",
                            zebra
                          )}
                        >
                          {value === null ? (
                            <span className="text-muted-foreground/60">–</span>
                          ) : column.pill ? (
                            <span
                              className="-mr-1.5 inline-block rounded-md px-1.5 py-0.5"
                              style={{ background: column.pill }}
                            >
                              {value}
                            </span>
                          ) : (
                            value
                          )}
                        </td>
                      );
                    })
                  )}
                  <td aria-hidden className={cn("border-b border-b-border/60", filler, zebra)} />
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
        {/* Room to scroll the last rows clear of the tab bar floating over the table. */}
        {fill && <div className="hidden h-4 md:block" aria-hidden />}
      </div>
    </div>
  );
}
