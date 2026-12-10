import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useRevalidator } from "react-router";

/** New readings arrive on the server every 10 minutes, so the app checks that often while open. */
export const REFRESH_INTERVAL_MS = 10 * 60_000;
/** Coming back sooner than this after the last refresh keeps the readings on screen. */
export const REFRESH_MIN_AGE_MS = 2 * 60_000;

// Counts the refreshes, so parts of a page that load their own data (the history charts)
// can fetch their newest readings too.
let refreshes = 0;
const listeners = new Set<() => void>();
function announceRefresh() {
  refreshes += 1;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// When the app last asked for new readings, by itself or when pulled down.
let lastRefresh = Date.now();

// Whether a refresh with its own way of showing it, pulling down, is under way.
let quiet = false;
const quietListeners = new Set<() => void>();
function setQuiet(next: boolean) {
  quiet = next;
  for (const listener of quietListeners) listener();
}

/**
 * Fetches the page's newest readings, including the ones parts of the page load for
 * themselves. Resolves once they have arrived. A `quiet` refresh shows its own progress,
 * so the loading bar leaves it alone.
 */
export function refreshReadings(revalidate: () => Promise<void>, options?: { quiet?: boolean }) {
  lastRefresh = Date.now();
  announceRefresh();
  if (!options?.quiet) return revalidate();
  setQuiet(true);
  return revalidate().finally(() => setQuiet(false));
}

/** Whether a refresh that shows its own progress is under way (see `refreshReadings`). */
export function useQuietRefresh() {
  return useSyncExternalStore(
    (listener) => {
      quietListeners.add(listener);
      return () => quietListeners.delete(listener);
    },
    () => quiet,
    () => false
  );
}

/** A number that goes up each time the app refreshes its readings. */
export function useRefreshCount() {
  return useSyncExternalStore(
    subscribe,
    () => refreshes,
    () => 0
  );
}

/**
 * Whether readings fetched at `fetchedAt` are recent enough to show again as they are, as
 * when going back to a page. Older ones are fetched again, as the app does while open.
 */
export function isRecent(fetchedAt: number, now = Date.now()) {
  return now - fetchedAt < REFRESH_INTERVAL_MS;
}

/** Whether readings last fetched at `last` should be fetched again at `now`. */
export function isDue(last: number, now: number) {
  return now - last >= REFRESH_MIN_AGE_MS;
}

/**
 * Keeps the readings current without a reload. A phone keeps a backgrounded page as it
 * was, so coming back to Safari or the home-screen app would otherwise show old readings.
 * The page's data is fetched again when it comes back into view or back online, and every
 * 10 minutes while it is on screen. Only the readings are fetched, not the page itself,
 * and nothing is fetched while it is hidden. A past day's readings don't change, so they
 * are left alone.
 */
export function useFreshData() {
  const { revalidate } = useRevalidator();
  const { search } = useLocation();
  const live = !new URLSearchParams(search).has("date");

  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setInterval> | undefined;

    const refresh = () => {
      if (!navigator.onLine) return;
      void refreshReadings(revalidate);
    };
    const startTimer = () => {
      clearInterval(timer);
      timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    };
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      if (isDue(lastRefresh, Date.now())) refresh();
      startTimer();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") onShow();
      else clearInterval(timer);
    };
    // A page Safari restores from its back/forward cache doesn't always report a
    // visibility change, but it does fire `pageshow`.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onShow();
    };
    const onOnline = () => {
      if (document.visibilityState === "visible" && isDue(lastRefresh, Date.now())) refresh();
    };

    if (document.visibilityState === "visible") startTimer();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
    };
  }, [live, revalidate]);
}
