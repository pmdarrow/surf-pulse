import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Link,
  useLocation,
  useRevalidator,
  useSearchParams,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { ChevronRight, GripVertical, Minus, Plus, Star } from "lucide-react";
import { BottomTabBar, Brand, HeaderControls, PageHeader, TabBar } from "@/components/AppChrome";
import { ReadingsStrip } from "@/components/ReadingsStrip";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { parseFavourites } from "@/lib/favourites";
import { formatTime } from "@/lib/formatting";
import { useAppState } from "@/lib/app-state";
import type { MapStation } from "@/lib/station-map";
import { loadStationSnapshot } from "@/lib/station-snapshot";
import { TRACKED_STATIONS, stationKey } from "@/lib/stations";
import { favouritesPath, mapPath, stationPath } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { localDate, noonWindow, resolveViewDate, type ViewDate } from "@/lib/view-date";
import type { Route } from "./+types/favourites";

const DESCRIPTION = "Surf conditions tracker - aggregates wave and wind data for surf decisions";
const OG_IMAGE = "https://surf-pulse.pmdarrow.workers.dev/og-image.png";
const UNDO_MS = 6000;

export function meta() {
  return [
    { title: "Surf Pulse" },
    { name: "description", content: DESCRIPTION },
    // Open Graph (Facebook, iMessage, Slack, etc.)
    { property: "og:title", content: "Surf Pulse" },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:image", content: OG_IMAGE },
    { property: "og:type", content: "website" },
    // Twitter
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: "Surf Pulse" },
    { name: "twitter:description", content: DESCRIPTION },
    { name: "twitter:image", content: OG_IMAGE },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = drizzle(context.get(cloudflareContext).env.DB);
  const cookie = request.headers.get("Cookie");
  const now = new Date();
  const viewDate = resolveViewDate(request, now);
  const favourites = parseFavourites(cookie);
  const tracked = favourites.flatMap(
    (key) => TRACKED_STATIONS.find((station) => stationKey(station) === key) ?? []
  );
  const window = viewDate.date ? noonWindow(viewDate.date, viewDate.timeZone) : undefined;
  const stations = await loadStationSnapshot(
    db,
    tracked,
    window ? new Date(window.end) : now,
    window
  );

  return {
    stations,
    favourites,
    viewDate,
  };
}

// Coming back to this page shows the readings it last had straight away, then
// refreshes them. Without this, every return waits on the server first.
let lastLoad: { key: string; data: Awaited<ReturnType<typeof loader>> } | null = null;
let servedFromMemory = false;
let skipMemory = false;
const loadKey = (search: string) =>
  `${new URLSearchParams(search).get("date") ?? ""}|${document.cookie.match(/(?:^|;\s*)favs=([^;]*)/)?.[1] ?? ""}`;

export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  const key = loadKey(new URL(request.url).search);
  if (!skipMemory && lastLoad?.key === key) {
    servedFromMemory = true;
    return lastLoad.data;
  }
  skipMemory = false;
  return serverLoader();
}

/** Entering or leaving edit mode shows the same readings, so there is nothing to reload. */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (
    currentUrl.searchParams.has("edit") !== nextUrl.searchParams.has("edit") &&
    currentUrl.searchParams.get("date") === nextUrl.searchParams.get("date")
  ) {
    return false;
  }
  return defaultShouldRevalidate;
}

const weekdayFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone });

/** "5:05 PM", with the weekday when the reading is from another day than the one shown. */
function readingTime(station: MapStation, { date, today, timeZone }: ViewDate) {
  if (!station.timestamp) return date ? "No readings" : "No readings yet";
  const time = formatTime(station.timestamp, timeZone);
  if (date) return `${weekdayFormat(timeZone).format(new Date(station.timestamp))} ${time}`;
  const sameDay = localDate(new Date(station.timestamp), timeZone) === today;
  const label = sameDay
    ? time
    : `${weekdayFormat(timeZone).format(new Date(station.timestamp))} ${time}`;
  return station.stale ? `${label} · stale` : label;
}

const card = "block rounded-2xl border border-border/80 bg-card p-3 shadow-sm";
const darkButton =
  "control-focus inline-flex h-11 items-center justify-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800";

export default function Favourites({ loaderData }: Route.ComponentProps) {
  const { stations, viewDate } = loaderData;
  const [searchParams] = useSearchParams();
  const edit = searchParams.has("edit");
  const { date } = viewDate;
  const { preferences, favourites, stationView } = useAppState();
  const [removed, setRemoved] = useState<{ station: MapStation; index: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { revalidate, state } = useRevalidator();

  const byId = new Map(stations.map((station) => [station.id, station]));
  const list = favourites.keys.flatMap((key) => byId.get(key) ?? []);

  // Favourites carried over from an older visit have no readings until the page reloads its data.
  const missing = favourites.keys.some((key) => !byId.has(key));
  const requested = useRef(false);
  useEffect(() => {
    if (missing && !requested.current && state === "idle") {
      requested.current = true;
      void revalidate();
    }
  }, [missing, revalidate, state]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // Keep the latest readings for the next visit, and refresh ones shown from memory.
  const { search } = useLocation();
  useEffect(() => {
    lastLoad = { key: loadKey(search), data: loaderData };
  }, [loaderData, search]);
  useEffect(() => {
    if (!servedFromMemory) return;
    servedFromMemory = false;
    skipMemory = true;
    void revalidate();
  }, [revalidate, loaderData]);

  // Dragging a card by its handle: the card follows the pointer and the cards it
  // passes slide out of the way. The order changes when the card is dropped.
  const items = useRef(new Map<string, HTMLLIElement>());
  const [drag, setDrag] = useState<{
    id: string;
    from: number;
    to: number;
    dy: number;
    startY: number;
    /** Where the middle of each card was when the drag began. */
    middles: number[];
    /** How far the other cards move: this card's height plus the gap between cards. */
    step: number;
  } | null>(null);
  const startDrag = (event: PointerEvent<HTMLButtonElement>, id: string, from: number) => {
    if (event.button !== 0) return;
    const rects = list.flatMap(
      (station) => items.current.get(station.id)?.getBoundingClientRect() ?? []
    );
    const own = rects[from];
    if (!own || rects.length !== list.length) return;
    const next = rects[from + 1];
    const previous = rects[from - 1];
    const gap = next ? next.top - own.bottom : previous ? own.top - previous.bottom : 0;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      id,
      from,
      to: from,
      dy: 0,
      startY: event.clientY,
      middles: rects.map((rect) => rect.top + rect.height / 2),
      step: own.height + gap,
    });
  };
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const dy = event.clientY - drag.startY;
    const middle = drag.middles[drag.from] + dy;
    // The new position is the number of other cards whose middle is above this one's.
    const to = drag.middles.filter((other, index) => index !== drag.from && other < middle).length;
    setDrag({ ...drag, dy, to });
  };
  const cancelDrag = () => setDrag(null);
  const endDrag = () => {
    if (drag && drag.to !== drag.from) favourites.move(drag.id, drag.to - drag.from);
    setDrag(null);
  };
  const dragTransform = (id: string, index: number) => {
    if (!drag) return undefined;
    if (id === drag.id) return `translateY(${drag.dy}px) scale(1.02)`;
    if (drag.from < index && index <= drag.to) return `translateY(${-drag.step}px)`;
    if (drag.to <= index && index < drag.from) return `translateY(${drag.step}px)`;
    return undefined;
  };

  const remove = (station: MapStation) => {
    setRemoved({ station, index: favourites.keys.indexOf(station.id) });
    favourites.remove(station.id);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setRemoved(null), UNDO_MS);
  };
  const undo = () => {
    if (!removed) return;
    favourites.insert(removed.station.id, removed.index);
    clearTimeout(undoTimer.current);
    setRemoved(null);
  };

  return (
    <main className="min-h-dvh bg-background pb-28 text-foreground md:pb-10">
      <PageHeader start={<Brand date={date} />} tabs={<TabBar active="favourites" date={date} />}>
        <HeaderControls viewDate={viewDate} />
      </PageHeader>

      <div className="mx-auto w-full max-w-2xl px-4 sm:px-6">
        <div className="flex h-11 items-center justify-between gap-3 pt-1">
          <h1 className="text-2xl leading-8 font-medium">My stations</h1>
          {edit ? (
            <Link to={favouritesPath({ date })} replace className={cn(darkButton, "h-9 px-4")}>
              Done
            </Link>
          ) : (
            list.length > 0 && (
              <Link
                to={favouritesPath({ date, edit: true })}
                replace
                className="control-focus inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold hover:bg-muted"
              >
                Edit
              </Link>
            )
          )}
        </div>

        {list.length === 0 && !edit ? (
          <div className="mt-16 flex flex-col items-center px-4 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-cyan-100 text-cyan-800 shadow-[inset_0_0_0_1px_var(--color-cyan-200)]">
              <Star className="size-6" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold">No stations yet</h2>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              Open a station on the map and tap its star to keep its readings here.
            </p>
            <Link to={mapPath(null, { date })} className={cn(darkButton, "mt-5")}>
              Find stations on the map
            </Link>
          </div>
        ) : (
          <ul className={cn("mt-3 space-y-3", drag && "select-none")}>
            {list.map((station, index) => (
              <li
                key={station.id}
                ref={(element) => {
                  if (element) items.current.set(station.id, element);
                  else items.current.delete(station.id);
                }}
                className={cn(
                  "relative",
                  drag?.id === station.id
                    ? "z-10"
                    : drag &&
                        "transition-transform duration-150 ease-out motion-reduce:transition-none"
                )}
                style={{ transform: dragTransform(station.id, index) }}
              >
                {edit ? (
                  // The remove button has its own column on the left, centred against
                  // the card. The card keeps the height it has outside edit mode.
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      aria-label={`Remove ${station.name}`}
                      className="control-focus flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700"
                      onClick={() => remove(station)}
                    >
                      <Minus className="size-4" strokeWidth={3} aria-hidden />
                    </button>
                    <div
                      className={cn(
                        card,
                        "min-w-0 flex-1",
                        drag?.id === station.id && "shadow-[0_10px_28px_rgb(15_23_42/0.22)]"
                      )}
                    >
                      <div className="flex items-baseline gap-2">
                        <h2 className="min-w-0 truncate text-[1.0625rem] leading-6 font-semibold">
                          {station.name}
                        </h2>
                        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                          {readingTime(station, viewDate)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Reorder ${station.name}. Drag, or use the up and down arrow keys`}
                          // Negative margins keep the larger touch target from making the row taller.
                          className="control-focus -my-1.5 -mr-2 ml-auto flex size-9 shrink-0 cursor-grab touch-none items-center justify-center self-center rounded-full text-slate-500 select-none [-webkit-tap-highlight-color:transparent] hover:bg-muted active:cursor-grabbing"
                          onPointerDown={(event) => startDrag(event, station.id, index)}
                          onPointerMove={moveDrag}
                          onPointerUp={endDrag}
                          onPointerCancel={cancelDrag}
                          onKeyDown={(event) => {
                            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                            event.preventDefault();
                            favourites.move(station.id, event.key === "ArrowUp" ? -1 : 1);
                          }}
                        >
                          <GripVertical className="size-5" aria-hidden />
                        </button>
                      </div>
                      <ReadingsStrip station={station} units={preferences} className="mt-2" />
                    </div>
                  </div>
                ) : (
                  <Link
                    to={stationPath(station, { view: stationView, date })}
                    className={cn(
                      card,
                      "control-focus transition-shadow hover:shadow-md active:bg-slate-50"
                    )}
                  >
                    <div className="flex items-baseline gap-2">
                      <h2 className="min-w-0 truncate text-[1.0625rem] leading-6 font-semibold">
                        {station.name}
                      </h2>
                      <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                        {readingTime(station, viewDate)}
                      </span>
                      <ChevronRight
                        className="ml-auto size-5 shrink-0 self-center text-slate-900"
                        aria-hidden
                      />
                    </div>
                    <ReadingsStrip station={station} units={preferences} className="mt-2" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}

        {/* The empty state has its own button for this. */}
        {(edit || list.length > 0) && (
          <Link
            to={mapPath(null, { date })}
            className="control-focus mt-3 flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-400 text-sm font-semibold text-slate-700 hover:bg-card"
          >
            <Plus className="size-4" aria-hidden />
            Add stations from the map
          </Link>
        )}
      </div>

      {removed && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-40 flex justify-center px-4 md:bottom-6"
        >
          <div className="flex items-center gap-3 rounded-full bg-slate-900 py-1.5 pr-1.5 pl-4 text-sm text-white shadow-lg">
            <span className="truncate">Removed {removed.station.name}</span>
            <button
              type="button"
              className="control-focus h-8 cursor-pointer rounded-full bg-white/15 px-3.5 font-semibold hover:bg-white/25"
              onClick={undo}
            >
              Undo
            </button>
          </div>
        </div>
      )}

      <BottomTabBar active="favourites" date={date} />
    </main>
  );
}
