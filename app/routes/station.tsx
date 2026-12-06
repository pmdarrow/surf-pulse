import { Link, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { ChevronLeft, Map as MapIcon } from "lucide-react";
import { BottomTabBar, HeaderControls, PageHeader, TabBar } from "@/components/AppChrome";
import { ReadingsStrip } from "@/components/ReadingsStrip";
import { StationHistoryView } from "@/components/station-map/StationHistoryView";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { formatCompactElapsedTime, formatTime } from "@/lib/formatting";
import { useAppState } from "@/lib/app-state";
import { loadStationSnapshot } from "@/lib/station-snapshot";
import { findTrackedStation } from "@/lib/stations";
import { favouritesPath, mapPath, parseView, stationPath, type HistoryView } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { dayEnd, formatDay, formatLongDay, noonWindow, resolveViewDate } from "@/lib/view-date";
import type { Route } from "./+types/station";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? `${loaderData.station.name} · Surf Pulse` : "Surf Pulse" }];
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const tracked = findTrackedStation(params.source, params.stationId);
  if (!tracked) throw new Response("Station not found", { status: 404 });

  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const viewDate = resolveViewDate(request, now);
  const window = viewDate.date ? noonWindow(viewDate.date, viewDate.timeZone) : undefined;
  const [station] = await loadStationSnapshot(
    db,
    [tracked],
    window ? new Date(window.end) : now,
    window
  );
  if (!station) throw new Response("Station not found", { status: 404 });

  return {
    station,
    viewDate,
    currentTime: now.toISOString(),
    // A past day's history runs to the end of that day and opens centred on noon.
    until: viewDate.date ? new Date(dayEnd(viewDate.date, viewDate.timeZone)).toISOString() : null,
    noon: window?.noon ?? null,
  };
}

/** Switching between chart and table shows the same readings, so there is nothing to reload. */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.searchParams.get("date") === nextUrl.searchParams.get("date")
  ) {
    return false;
  }
  return defaultShouldRevalidate;
}

const VIEWS: { view: HistoryView; label: string }[] = [
  { view: "chart", label: "Chart" },
  { view: "table", label: "Table" },
];

export default function StationPage({ loaderData }: Route.ComponentProps) {
  const { station, viewDate, currentTime, until, noon } = loaderData;
  const { date, timeZone } = viewDate;
  const [searchParams] = useSearchParams();
  const view = parseView(searchParams.get("view"));
  const table = view === "table";
  const { preferences } = useAppState();

  const kind = station.kind === "buoy" ? "Buoy" : "Wind station";
  const age = station.timestamp
    ? formatCompactElapsedTime(station.timestamp, currentTime, { includeMinutes: true })?.replace(
        /(\d+)(min|hr|d)/g,
        "$1 $2"
      )
    : null;
  const status = date
    ? station.timestamp
      ? `${formatLongDay(date)} at ${formatTime(station.timestamp, timeZone)}`
      : `No readings around noon on ${formatDay(date)}`
    : age
      ? `Updated ${age} ago${station.stale ? " · stale" : ""}`
      : "No observations yet";
  const gutter = "px-4 sm:px-6";

  return (
    <main
      className={cn(
        "flex min-h-dvh flex-col bg-background text-foreground",
        table
          ? // On a phone the table scrolls with the page, down and sideways, so Safari keeps
            // drawing it behind its toolbar. The page is as wide as the table for that.
            // With more room the table scrolls inside its card and the page stays put.
            "w-max min-w-full pb-28 md:h-dvh md:w-auto md:overflow-hidden md:pb-0"
          : "pb-24 md:pb-8"
      )}
    >
      {/* The header and readings keep their place while the table scrolls sideways. */}
      <div className={cn(table && "sticky left-0 z-30 w-screen md:static md:w-auto")}>
        <PageHeader
          start={
            <Link
              to={favouritesPath({ date })}
              className="control-surface control-interaction control-focus flex h-8 shrink-0 items-center gap-0.5 pr-3 pl-1.5 text-[0.8125rem] leading-none font-semibold"
            >
              <ChevronLeft className="size-4" aria-hidden />
              My stations
            </Link>
          }
          tabs={<TabBar active="favourites" date={date} />}
        >
          <HeaderControls viewDate={viewDate} />
        </PageHeader>
      </div>

      <div
        className={cn(
          "mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-3.5 pb-3.5",
          table && "sticky left-0 mx-0 w-screen md:static md:mx-auto md:w-full",
          gutter
        )}
      >
        <div>
          <h1 className="text-[1.375rem] leading-7 font-medium wrap-break-word">{station.name}</h1>
          <p className="text-xs leading-4 text-muted-foreground">
            {kind} · {status}
          </p>
        </div>
        {/* On a phone the two controls take the row's ends; with more room they sit together. */}
        <div className="flex items-center justify-between gap-2 md:justify-start md:gap-3">
          <div
            role="group"
            aria-label="View"
            className="flex h-11 items-center gap-1 rounded-full border border-border bg-muted p-1"
          >
            {VIEWS.map(({ view: option, label }) => (
              <Link
                key={option}
                to={stationPath(station, { view: option, date })}
                replace
                preventScrollReset
                aria-current={option === view ? "true" : undefined}
                className={cn(
                  "control-focus flex h-9 items-center rounded-full px-5 text-[0.8125rem] leading-none font-semibold",
                  option === view
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-foreground"
                )}
              >
                {label}
              </Link>
            ))}
          </div>
          <Link
            to={mapPath(station, { view, date })}
            className="control-focus flex h-11 items-center gap-1.5 rounded-full border border-border bg-card pr-3.5 pl-3 text-[0.8125rem] leading-none font-semibold hover:bg-muted"
          >
            <MapIcon className="size-4" aria-hidden />
            Show on map
          </Link>
        </div>
        <ReadingsStrip station={station} units={preferences} />
      </div>

      {/* On a phone the history runs edge to edge. With more room it becomes a card in
          the same column as the title and readings, lined up with their left edge. */}
      <div
        className={cn(
          "md:mx-auto md:w-full md:max-w-3xl md:px-6",
          table && "md:flex md:min-h-0 md:flex-1 md:flex-col md:pb-6"
        )}
      >
        <div
          className={cn(
            "border-y border-border bg-card [--history-gutter:1rem] sm:[--history-gutter:1.5rem] md:overflow-hidden md:rounded-2xl md:border md:[--history-gutter:1.25rem]",
            table ? "md:min-h-0 md:flex-1" : "py-3"
          )}
        >
          <StationHistoryView
            key={`${station.id}:${until ?? "now"}`}
            station={station}
            units={preferences}
            view={view}
            until={until}
            centerTime={noon ?? undefined}
            gutter="px-[var(--history-gutter)]"
            fill
          />
        </div>
      </div>

      <BottomTabBar active="favourites" date={date} />
    </main>
  );
}
