import { describe, expect, it } from "vitest";
import { shouldRevalidate as mapShouldRevalidate } from "@/routes/map";
import { shouldRevalidate as stationShouldRevalidate } from "@/routes/station";
import { REFRESH_INTERVAL_MS, REFRESH_MIN_AGE_MS, isDue, isRecent } from "../fresh-data";

describe("isDue", () => {
  it("keeps readings fetched moments ago", () => {
    expect(isDue(1_000, 1_000 + REFRESH_MIN_AGE_MS - 1)).toBe(false);
  });

  it("refreshes readings once they are a couple of minutes old", () => {
    expect(isDue(1_000, 1_000 + REFRESH_MIN_AGE_MS)).toBe(true);
  });
});

describe("isRecent", () => {
  it("shows readings under 10 minutes old again as they are", () => {
    expect(isRecent(1_000, 1_000 + REFRESH_INTERVAL_MS - 1)).toBe(true);
  });

  it("fetches readings again once they are 10 minutes old", () => {
    expect(isRecent(1_000, 1_000 + REFRESH_INTERVAL_MS)).toBe(false);
  });
});

const args = (current: string, next: string) =>
  ({
    currentUrl: new URL(current, "https://example.com"),
    nextUrl: new URL(next, "https://example.com"),
    defaultShouldRevalidate: true,
  }) as Parameters<typeof mapShouldRevalidate>[0];

describe("refreshing the readings", () => {
  it("reloads the map's readings for the same address", () => {
    expect(mapShouldRevalidate(args("/map/ec/44258", "/map/ec/44258"))).toBe(true);
  });

  it("still leaves the map alone when a station is opened", () => {
    expect(mapShouldRevalidate(args("/map", "/map/ec/44258"))).toBe(false);
  });

  it("reloads a station's readings for the same address", () => {
    expect(stationShouldRevalidate(args("/stations/ec/1", "/stations/ec/1"))).toBe(true);
  });

  it("still leaves a station alone when switching to the table", () => {
    expect(stationShouldRevalidate(args("/stations/ec/1", "/stations/ec/1?view=table"))).toBe(
      false
    );
  });
});
