import { redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { loadStationSnapshot } from "@/lib/station-snapshot";
import { TRACKED_STATIONS, findTrackedStation } from "@/lib/stations";
import { dayEnd, noonWindow, resolveViewDate } from "@/lib/view-date";
import type { Route } from "./+types/map";

export function meta() {
  return [{ title: "Station Map · Surf Pulse" }];
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  // An address for a station that no longer exists falls back to the plain map.
  if (
    (params.source !== undefined || params.stationId !== undefined) &&
    !findTrackedStation(params.source, params.stationId)
  ) {
    throw redirect(`/map${new URL(request.url).search}`);
  }
  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const viewDate = resolveViewDate(request, now);
  const window = viewDate.date ? noonWindow(viewDate.date, viewDate.timeZone) : undefined;
  const snapshotTime = window ? new Date(window.end) : now;
  const mapStations = await loadStationSnapshot(db, TRACKED_STATIONS, snapshotTime, window);

  return {
    stations: mapStations,
    missingLocations: TRACKED_STATIONS.length - mapStations.length,
    viewDate,
    currentTime: snapshotTime.toISOString(),
    // A past day's history runs to the end of that day and opens centred on noon.
    until: viewDate.date ? new Date(dayEnd(viewDate.date, viewDate.timeZone)).toISOString() : null,
    noon: window?.noon ?? null,
  };
}

/**
 * Opening a station or switching between chart and table shows the same
 * readings. Reloading them would rebuild the map.
 */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  // The same address again is the app refreshing its readings (see `useFreshData`).
  if (currentUrl.href === nextUrl.href) return defaultShouldRevalidate;
  if (currentUrl.searchParams.get("date") === nextUrl.searchParams.get("date")) return false;
  return defaultShouldRevalidate;
}

/**
 * The map itself is drawn by the layout (see `MapScreen`), which keeps it
 * mounted while other pages are in front. This route supplies its readings.
 */
export default function MapPage() {
  return null;
}
