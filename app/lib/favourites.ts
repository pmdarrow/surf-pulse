/**
 * Favourite stations, stored in a cookie so the server can render the list.
 * The value is an ordered list of station keys (`source:stationId`). Visitors
 * without the cookie start with a default set.
 */
import { useCallback, useEffect, useState } from "react";
import { TRACKED_STATIONS, currentStationKey, stationKey } from "./stations";

const COOKIE_NAME = "favs";
const LEGACY_BOOKMARK_PREFIX = "surf-pulse:bookmark:";
const trackedKeys = new Set(TRACKED_STATIONS.map(stationKey));

/** What a visitor sees before choosing their own: Halifax Harbour, Osborne Head, Western Head. */
export const DEFAULT_FAVOURITES = [
  "environment_canada:44258",
  "environment_canada:CAOS",
  "environment_canada:CWWE",
];

function clean(keys: unknown): string[] {
  if (!Array.isArray(keys)) return [];
  const seen = new Set<string>();
  for (const key of keys) {
    if (typeof key !== "string") continue;
    const current = currentStationKey(key);
    if (trackedKeys.has(current)) seen.add(current);
  }
  return [...seen];
}

/**
 * The visitor's favourites, or the defaults until they change something. An
 * empty list is a choice too: removing every station does not bring the defaults back.
 */
export function parseFavourites(cookieHeader: string | null): string[] {
  const match = cookieHeader?.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]*)`));
  if (!match) return clean(DEFAULT_FAVOURITES);
  try {
    const keys: unknown = JSON.parse(decodeURIComponent(match[1]));
    return Array.isArray(keys) ? clean(keys) : clean(DEFAULT_FAVOURITES);
  } catch {
    return clean(DEFAULT_FAVOURITES);
  }
}

export function serializeFavourites(keys: string[]): string {
  const value = encodeURIComponent(JSON.stringify(clean(keys)));
  const maxAge = 100 * 365 * 24 * 60 * 60; // ~100 years in seconds
  return `${COOKIE_NAME}=${value}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

/** Stations bookmarked before favourites moved into a cookie. */
function legacyBookmarks(): string[] {
  try {
    const keys = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(LEGACY_BOOKMARK_PREFIX) && localStorage.getItem(key) === "1") {
        keys.push(key.slice(LEGACY_BOOKMARK_PREFIX.length));
      }
    }
    for (const key of keys) localStorage.removeItem(LEGACY_BOOKMARK_PREFIX + key);
    return clean(keys);
  } catch {
    return [];
  }
}

export interface Favourites {
  keys: string[];
  has: (key: string) => boolean;
  toggle: (key: string) => void;
  remove: (key: string) => void;
  /** Put a station back at a position, used to undo a removal. */
  insert: (key: string, index: number) => void;
  move: (key: string, offset: number) => void;
}

/** Favourites for a page, starting from the server's copy of the cookie. */
export function useFavourites(initial: string[]): Favourites {
  const [keys, setKeys] = useState(initial);

  const update = useCallback((change: (keys: string[]) => string[]) => {
    setKeys((current) => {
      const next = clean(change(current));
      document.cookie = serializeFavourites(next);
      return next;
    });
  }, []);

  useEffect(() => {
    // Browser storage is only readable after the page has hydrated.
    const timer = setTimeout(() => {
      const legacy = legacyBookmarks();
      if (legacy.length) update((current) => [...current, ...legacy]);
    });
    return () => clearTimeout(timer);
  }, [update]);

  const toggle = useCallback(
    (key: string) =>
      update((current) =>
        current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]
      ),
    [update]
  );
  const remove = useCallback(
    (key: string) => update((current) => current.filter((entry) => entry !== key)),
    [update]
  );
  const insert = useCallback(
    (key: string, index: number) =>
      update((current) => {
        const rest = current.filter((entry) => entry !== key);
        rest.splice(Math.max(0, Math.min(index, rest.length)), 0, key);
        return rest;
      }),
    [update]
  );
  const move = useCallback(
    (key: string, offset: number) =>
      update((current) => {
        const from = current.indexOf(key);
        const to = from + offset;
        if (from < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        next.splice(to, 0, ...next.splice(from, 1));
        return next;
      }),
    [update]
  );
  const has = useCallback((key: string) => keys.includes(key), [keys]);

  return { keys, has, toggle, remove, insert, move };
}
