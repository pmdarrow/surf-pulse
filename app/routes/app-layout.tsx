import { useMemo, useState } from "react";
import { Outlet, useLocation, useMatches, useNavigation, useRouteLoaderData } from "react-router";
import { MapScreen } from "@/components/MapScreen";
import { PullToRefresh } from "@/components/PullToRefresh";
import { Toaster } from "@/components/ui/sonner";
import { AppStateContext, type AppState } from "@/lib/app-state";
import { parseFavourites, useFavourites } from "@/lib/favourites";
import { useFreshData } from "@/lib/fresh-data";
import { parsePreferences, setPreferences, type UserPreferences } from "@/lib/preferences";
import { parseSavedView, parseView, serializeSavedView, type HistoryView } from "@/lib/urls";
import { useScreenPageHeight } from "@/lib/use-screen-page-height";
import { parseViewDate, type ViewDate } from "@/lib/view-date";
import type { Route } from "./+types/app-layout";
import type { loader as mapLoader } from "./map";

export function loader({ request }: Route.LoaderArgs) {
  const cookie = request.headers.get("Cookie");
  return {
    favourites: parseFavourites(cookie),
    preferences: parsePreferences(cookie),
    stationView: parseSavedView(cookie),
  };
}

const isMapPath = (pathname: string) => pathname === "/map" || pathname.startsWith("/map/");

/** The open station and view named by a map address, as a comparable string. */
function selectionKey({ pathname, search }: { pathname: string; search: string }) {
  const [source, stationId] = pathname.split("/").slice(2).map(decodeURIComponent);
  return JSON.stringify([
    source ?? null,
    stationId ?? null,
    parseView(new URLSearchParams(search).get("view")),
  ]);
}

/** Units and favourites are read from the cookies once; after that the page holds them. */
export function shouldRevalidate() {
  return false;
}

/**
 * Wraps every screen. It holds the units and favourites they share, and keeps
 * the map mounted once it has been opened: building the map is slow, so other
 * pages are shown in front of it rather than in place of it.
 */
export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const [preferences, setPrefs] = useState<UserPreferences>(loaderData.preferences);
  const favourites = useFavourites(loaderData.favourites);
  const [stationView, setView] = useState(loaderData.stationView);
  useScreenPageHeight();
  useFreshData();

  // Defined only while the map page is the one in front.
  const liveMap = useRouteLoaderData<typeof mapLoader>("routes/map");
  const location = useLocation();
  const navigation = useNavigation();
  const onMap = liveMap !== undefined;
  // On the way to the map: show the one already built straight away, while its readings refresh.
  const pendingMap = !onMap && navigation.location && isMapPath(navigation.location.pathname);
  const mapLocation = onMap ? location : pendingMap ? navigation.location : undefined;
  const liveSelection = mapLocation ? selectionKey(mapLocation) : null;

  // Remember the map's readings and open station while another page is in front.
  const [keptMap, setKeptMap] = useState(liveMap);
  if (liveMap && liveMap !== keptMap) setKeptMap(liveMap);
  const [keptSelection, setKeptSelection] = useState(liveSelection);
  if (liveSelection !== null && liveSelection !== keptSelection) setKeptSelection(liveSelection);

  const mapData = liveMap ?? keptMap;
  // Before the map has ever loaded, its header can still show the day being opened.
  const matches = useMatches();
  const knownDay = matches
    .map((match) => (match.loaderData as { viewDate?: ViewDate } | undefined)?.viewDate)
    .find((viewDate) => viewDate !== undefined);
  const pendingSearch = navigation.location?.search;
  const shellDay = useMemo(
    () =>
      knownDay && pendingSearch !== undefined
        ? {
            ...knownDay,
            date: parseViewDate(new URLSearchParams(pendingSearch).get("date"), knownDay.today),
          }
        : knownDay,
    [knownDay, pendingSearch]
  );
  const mapDay = mapData?.viewDate ?? shellDay;
  const showMap = onMap || (pendingMap && mapDay !== undefined);
  const currentSelection = liveSelection ?? keptSelection;
  const selection = useMemo(() => {
    const [source, stationId, view] = currentSelection
      ? (JSON.parse(currentSelection) as [string | null, string | null, HistoryView])
      : [null, null, parseView(null)];
    return source !== null && stationId !== null
      ? { source, stationId, view }
      : { source: null, stationId: null, view };
  }, [currentSelection]);

  const state = useMemo<AppState>(
    () => ({
      preferences,
      setPreferences: (next) => {
        setPrefs(next);
        setPreferences(next);
      },
      favourites,
      stationView,
      setStationView: (next) => {
        setView(next);
        document.cookie = serializeSavedView(next);
      },
      mapReturn: mapData && selection.source !== null ? selection : null,
    }),
    [preferences, favourites, stationView, mapData, selection]
  );

  return (
    <AppStateContext value={state}>
      {/* The page being left steps aside as soon as the map is shown. */}
      <div className={showMap && !onMap ? "hidden" : "contents"}>
        <Outlet />
      </div>
      {mapDay && (mapData || showMap) && (
        <MapScreen
          data={mapData ?? null}
          viewDate={mapDay}
          active={Boolean(showMap)}
          selection={selection}
        />
      )}
      {/* Dragging the map moves the map, so pulling down to refresh is for the other pages. */}
      <PullToRefresh enabled={!showMap && knownDay !== undefined} />
      {/* Messages sit above the tab bar that floats at the bottom of a phone screen. */}
      <Toaster
        position="bottom-center"
        mobileOffset={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom, 0px))" }}
        offset={{ bottom: "1.5rem" }}
      />
    </AppStateContext>
  );
}
