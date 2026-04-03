/**
 * Tests for the scrape-observations job.
 */

import { describe, it, expect, vi } from "vitest";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ObservationData } from "@scrapers/base";
import { hasAnyData, storeObservations } from "../scrape-observations";

/** Helper to build a minimal ObservationData. */
function makeObs(overrides: Partial<ObservationData> = {}): ObservationData {
  return {
    stationId: "44011",
    source: "ndbc",
    timestamp: new Date("2026-01-01T00:00:00Z"),
    sigWaveHeightM: 1.5,
    ...overrides,
  };
}

/** Create a mock DrizzleD1Database that tracks batch calls. */
function createMockDb(): DrizzleD1Database {
  const queryStub = {
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
  };

  return {
    insert: vi.fn(() => queryStub),
    update: vi.fn(() => queryStub),
    batch: vi.fn(async () => []),
  } as unknown as DrizzleD1Database;
}

describe("hasAnyData", () => {
  it("returns true when at least one data field is present", () => {
    expect(hasAnyData(makeObs({ sigWaveHeightM: 2.0 }))).toBe(true);
    expect(hasAnyData(makeObs({ windSpeedKmh: 10 }))).toBe(true);
    expect(hasAnyData(makeObs({ airTempC: 5 }))).toBe(true);
    expect(hasAnyData(makeObs({ pressureHpa: 1013 }))).toBe(true);
  });

  it("returns false when all data fields are undefined", () => {
    expect(hasAnyData({ stationId: "test", source: "ndbc", timestamp: new Date() })).toBe(false);
  });

  it("treats zero as a valid data value", () => {
    expect(hasAnyData(makeObs({ sigWaveHeightM: undefined, windSpeedKmh: 0 }))).toBe(true);
  });
});

describe("storeObservations", () => {
  it("upserts valid observations via db.batch()", async () => {
    const db = createMockDb();
    const result = await storeObservations(db, [
      makeObs({ timestamp: new Date("2026-01-01T00:00:00Z") }),
      makeObs({ timestamp: new Date("2026-01-01T00:10:00Z") }),
    ]);

    expect(result.stored).toBe(2);
    // Two batch calls: one for observations, one for station latestObservationAt
    expect(db.batch).toHaveBeenCalledTimes(2);
  });

  it("skips observations without timestamps", async () => {
    const db = createMockDb();
    const result = await storeObservations(db, [makeObs({ timestamp: undefined })]);

    expect(result.stored).toBe(0);
    expect(result.skippedNoTimestamp).toContain("ndbc:44011");
  });

  it("skips observations with no data fields", async () => {
    const db = createMockDb();
    const result = await storeObservations(db, [
      { stationId: "44011", source: "ndbc", timestamp: new Date("2026-01-01T00:00:00Z") },
    ]);

    expect(result.stored).toBe(0);
    expect(result.skippedEmpty).toBe(1);
  });

  it("does not call db.batch when there are no valid observations", async () => {
    const db = createMockDb();
    await storeObservations(db, []);

    expect(db.batch).not.toHaveBeenCalled();
  });

  it("handles a mix of valid, no-timestamp, and no-data observations", async () => {
    const db = createMockDb();
    const result = await storeObservations(db, [
      makeObs({ stationId: "A", timestamp: new Date("2026-01-01T00:00:00Z") }),
      makeObs({ stationId: "B", timestamp: undefined }),
      { stationId: "C", source: "ndbc", timestamp: new Date("2026-01-01T00:00:00Z") },
      makeObs({ stationId: "D", timestamp: new Date("2026-01-01T00:10:00Z") }),
    ]);

    expect(result.stored).toBe(2);
    expect(result.skippedNoTimestamp).toEqual(["ndbc:B"]);
    expect(result.skippedEmpty).toBe(1);
  });

  it("batches station updates for each unique station", async () => {
    const db = createMockDb();
    await storeObservations(db, [
      makeObs({ stationId: "44011", source: "ndbc", timestamp: new Date("2026-01-01T00:00:00Z") }),
      makeObs({ stationId: "44011", source: "ndbc", timestamp: new Date("2026-01-01T00:10:00Z") }),
      makeObs({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date("2026-01-01T00:00:00Z"),
      }),
    ]);

    // First batch: 3 observation upserts, second batch: 2 station updates
    expect(db.batch).toHaveBeenCalledTimes(2);
  });
});
