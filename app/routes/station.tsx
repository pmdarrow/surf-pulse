import { useEffect } from "react";
import { StaleBadge } from "@/components/StaleBadge";
import {
  Link,
  useLocation,
  useSearchParams,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { ChevronLeft } from "lucide-react";
import { BottomTabBar, HeaderControls, PageHeader, TabBar } from "@/components/AppChrome";
import { ReadingsStrip } from "@/components/ReadingsStrip";
import { StationCredit } from "@/components/StationCredit";
import { Button } from "@/components/ui/button";
// Bundled with the page rather than fetched on first use, so the charts can draw as soon as
// the page starts up.
import StationHistoryCharts from "@/components/station-map/StationHistoryCharts";
import { StationHistoryView } from "@/components/station-map/StationHistoryView";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { formatUpdatedAt } from "@/lib/formatting";
import { isRecent } from "@/lib/fresh-data";
import { useAppState } from "@/lib/app-state";
import { loadHistoryPage } from "@/lib/station-history.server";
import { loadStationSnapshot } from "@/lib/station-snapshot";
import { findTrackedStation } from "@/lib/stations";
import { favouritesPath, parseView, stationPath, type HistoryView } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { dayEnd, formatDay, noonWindow, resolveViewDate } from "@/lib/view-date";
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
  // A past day's history runs to the end of that day and opens centred on noon.
  const until = viewDate.date ? new Date(dayEnd(viewDate.date, viewDate.timeZone)) : null;
  // The readings are the page, so it waits for them rather than showing a placeholder.
  // Both lookups run at once. If the readings fail, the page asks for them again itself.
  const [[station], history] = await Promise.all([
    loadStationSnapshot(db, [tracked], window ? new Date(window.end) : now, window),
    loadHistoryPage(db, tracked, until && until < now ? until : now).catch(() => null),
  ]);
  if (!station) throw new Response("Station not found", { status: 404 });

  return {
    station,
    viewDate,
    until: until?.toISOString() ?? null,
    noon: window?.noon ?? null,
    history,
  };
}

// Going back to a station shows the readings it last had if they are under 10 minutes old,
// rather than waiting on the server again.
type StationData = Awaited<ReturnType<typeof loader>>;
const remembered = new Map<string, { data: StationData; at: number }>();
const REMEMBERED_STATIONS = 10;
// The station and day on screen, or null while another page is.
let shownKey: string | null = null;
const memoryKey = ({ pathname, search }: { pathname: string; search: string }) =>
  `${pathname}|${new URLSearchParams(search).get("date") ?? ""}`;

function remember(key: string, data: StationData, at: number) {
  remembered.delete(key);
  remembered.set(key, { data, at });
  if (remembered.size > REMEMBERED_STATIONS) {
    remembered.delete(remembered.keys().next().value!);
  }
}

export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  const key = memoryKey(new URL(request.url));
  const saved = remembered.get(key);
  // Loading the station already showing is a refresh, which wants new readings.
  if (saved && key !== shownKey && isRecent(saved.at)) return saved.data;
  const data = await serverLoader();
  remember(key, data, Date.now());
  return data;
}

/** Switching between chart and table shows the same readings, so there is nothing to reload. */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  // The same address again is the app refreshing its readings (see `useFreshData`).
  if (currentUrl.href === nextUrl.href) return defaultShouldRevalidate;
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
  const { station, viewDate, until, noon, history } = loaderData;
  const { date } = viewDate;
  const [searchParams] = useSearchParams();
  const view = parseView(searchParams.get("view"));
  const table = view === "table";
  const { preferences, setStationView } = useAppState();

  const location = useLocation();
  const key = memoryKey(location);
  useEffect(() => {
    // The first page shown came with the page itself rather than through `clientLoader`.
    if (!remembered.has(key)) remember(key, loaderData, Date.now());
    shownKey = key;
    return () => {
      shownKey = null;
    };
  }, [key, loaderData]);

  const kind = station.kind === "buoy" ? "Buoy" : "Wind station";
  const status = date ? (
    station.timestamp ? (
      formatDay(date)
    ) : (
      `No readings on ${formatDay(date)}`
    )
  ) : station.timestamp ? (
    <>
      {formatUpdatedAt(
        station.timestamp,
        viewDate.timeZone,
        viewDate.today,
        preferences.timeFormat
      )}
      {station.stale && <StaleBadge />}
    </>
  ) : (
    "No observations yet"
  );
  const gutter = "px-4 sm:px-6";

  return (
    <main
      className={cn(
        // No minimum height, like My stations: the body already has this background.
        "flex flex-col bg-background text-foreground",
        table
          ? // The table scrolls with the page. On a phone it scrolls sideways with the page
            // too, so Safari keeps drawing it behind its toolbar, and the page is as wide as
            // the table for that. With more room the table fits its card.
            "station-table-page w-max min-w-full pb-28 md:w-auto md:pb-0"
          : "pb-24 md:pb-8"
      )}
    >
      {/* The header and readings keep their place while the table scrolls sideways. */}
      <div className={cn(table && "sticky left-0 z-30 w-screen md:static md:w-auto")}>
        <PageHeader
          start={
            <Button
              asChild
              size="sm"
              className="gap-0.5 text-compact leading-none font-semibold has-[>svg]:pr-3 has-[>svg]:pl-1.5"
            >
              <Link to={favouritesPath({ date })}>
                <ChevronLeft className="size-4" aria-hidden />
                My stations
              </Link>
            </Button>
          }
          tabs={<TabBar active="favourites" date={date} />}
        >
          <HeaderControls viewDate={viewDate} />
        </PageHeader>
      </div>

      <div
        className={cn(
          "mx-auto w-full max-w-3xl shrink-0 pb-3.5",
          table && "sticky left-0 mx-0 w-screen md:static md:mx-auto md:w-full",
          gutter
        )}
      >
        {/* Give the status and credit the full width under the view switch on small screens. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
          <h1 className="text-[1.375rem] leading-7 font-medium wrap-break-word">{station.name}</h1>
          <div
            role="group"
            aria-label="View"
            className="-mt-1 flex h-10 items-center gap-1 rounded-full border border-border bg-muted p-1 sm:row-span-2 sm:mt-0"
          >
            {VIEWS.map(({ view: option, label }) => (
              <Link
                key={option}
                to={stationPath(station, { view: option, date })}
                replace
                preventScrollReset
                // My stations opens the next station in the view chosen here.
                onClick={() => setStationView(option)}
                aria-current={option === view ? "true" : undefined}
                className={cn(
                  "control-focus flex h-8 items-center rounded-full px-3.5 text-compact leading-none font-semibold",
                  option === view
                    ? "bg-segment text-segment-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </Link>
            ))}
          </div>
          <p className="col-span-full flex flex-wrap items-center justify-between gap-x-2 text-xs leading-4 text-muted-foreground sm:col-span-1 sm:justify-start sm:gap-x-3">
            <span>
              {kind} · {status}
            </span>
            <StationCredit station={station} />
          </p>
        </div>
        {/* With no reading, the line under the name already says so. */}
        {station.timestamp && (
          <ReadingsStrip station={station} units={preferences} className="mt-1" />
        )}
      </div>

      {/* On a phone the history runs edge to edge. With more room it becomes a card in
          the same column as the title and readings, lined up with their left edge. */}
      <div className={cn("md:mx-auto md:w-full md:max-w-3xl md:px-6", table && "md:pb-6")}>
        <div
          className={cn(
            // Clipping rounds the corners without making the card a scroll area of its own,
            // so the table's header still pins to the top of the screen.
            "border-y border-border bg-card [--history-gutter:1rem] sm:[--history-gutter:1.5rem] md:overflow-clip md:rounded-2xl md:border md:[--history-gutter:1.25rem]",
            !table && "py-3"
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
            initialHistory={history}
            charts={StationHistoryCharts}
            timeZone={viewDate.timeZone}
          />
        </div>
      </div>

      <BottomTabBar active="favourites" date={date} />
    </main>
  );
}
