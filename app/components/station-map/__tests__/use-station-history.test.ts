import { describe, expect, it } from "vitest";
import type { StationHistory } from "@/routes/station-history";
import { withNewestReadings } from "../use-station-history";

const reading = (timestamp: string, windSpeedKmh: number) =>
  ({ timestamp, windSpeedKmh }) as StationHistory["readings"][number];

const page = (
  start: string,
  end: string,
  readings: StationHistory["readings"]
): StationHistory => ({ start, end, readings, nextBefore: "older-cursor" });

describe("withNewestReadings", () => {
  const current = page("2026-12-04T00:00:00Z", "2026-12-08T10:00:00Z", [
    reading("2026-12-08T09:00:00Z", 10),
    reading("2026-12-08T10:00:00Z", 12),
  ]);

  it("adds newer readings and keeps the loaded start and cursor", () => {
    const fresh = page("2026-12-04T01:00:00Z", "2026-12-08T11:00:00Z", [
      reading("2026-12-08T10:00:00Z", 12),
      reading("2026-12-08T11:00:00Z", 15),
    ]);
    const merged = withNewestReadings(current, fresh);
    expect(merged.start).toBe(current.start);
    expect(merged.nextBefore).toBe("older-cursor");
    expect(merged.end).toBe("2026-12-08T11:00:00Z");
    expect(merged.readings.map((r) => r.windSpeedKmh)).toEqual([10, 12, 15]);
  });

  it("takes corrected values for a reading in both", () => {
    const fresh = page(current.start, current.end, [reading("2026-12-08T10:00:00Z", 13)]);
    expect(withNewestReadings(current, fresh).readings.map((r) => r.windSpeedKmh)).toEqual([
      10, 13,
    ]);
  });

  it("keeps newest-first order when the page is newest first", () => {
    const newestFirst = { ...current, readings: [...current.readings].reverse() };
    const fresh = page(current.start, "2026-12-08T11:00:00Z", [
      reading("2026-12-08T11:00:00Z", 15),
    ]);
    expect(withNewestReadings(newestFirst, fresh).readings.map((r) => r.timestamp)).toEqual([
      "2026-12-08T11:00:00Z",
      "2026-12-08T10:00:00Z",
      "2026-12-08T09:00:00Z",
    ]);
  });
});
