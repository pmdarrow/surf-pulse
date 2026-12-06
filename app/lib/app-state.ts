/**
 * State shared by every screen: units, favourites, and where the map was left.
 * It lives in the layout so that the map, which stays mounted in the
 * background, always shows the same units and stars as the page in front.
 */
import { createContext, useContext } from "react";
import type { Favourites } from "./favourites";
import type { UserPreferences } from "./preferences";
import type { HistoryView } from "./urls";

export interface MapReturn {
  source: string;
  stationId: string;
  view: HistoryView;
}

export interface AppState {
  preferences: UserPreferences;
  setPreferences: (preferences: UserPreferences) => void;
  favourites: Favourites;
  /** Chart or table, as last chosen on a station's page. My stations opens stations in it. */
  stationView: HistoryView;
  setStationView: (view: HistoryView) => void;
  /** The station that was open on the map, so the Map tab can return to it. */
  mapReturn: MapReturn | null;
}

export const AppStateContext = createContext<AppState | null>(null);

export function useAppState(): AppState {
  const state = useContext(AppStateContext);
  if (!state) throw new Error("useAppState must be used inside the app layout");
  return state;
}

/** Null outside the app layout, such as in the lab prototypes. */
export function useMapReturn(): MapReturn | null {
  return useContext(AppStateContext)?.mapReturn ?? null;
}
