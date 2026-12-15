import { describe, expect, it } from "vitest";
import { missedReportTimes, parseReportingMinutes } from "../missed-reports";

const at = (time: string) => Date.parse(`2026-12-15T${time}:00Z`);
const iso = (times: number[]) => times.map((time) => new Date(time).toISOString().slice(11, 16));

describe("parseReportingMinutes", () => {
  it("reads the stored list and ignores damaged values", () => {
    expect(parseReportingMinutes("[24,54]")).toEqual([24, 54]);
    expect(parseReportingMinutes(null)).toBeNull();
    expect(parseReportingMinutes("not json")).toBeNull();
    expect(parseReportingMinutes("[75]")).toBeNull();
    expect(parseReportingMinutes("[]")).toBeNull();
  });
});

describe("missedReportTimes", () => {
  const hourly = { intervalMinutes: 60, minutes: [5] };

  it("finds the gaps in a fixed hourly schedule", () => {
    const readings = [at("01:05"), at("02:06"), at("05:04")];
    expect(iso(missedReportTimes(readings, hourly, at("01:00"), at("05:40")))).toEqual([
      "03:05",
      "04:05",
    ]);
  });

  it("counts the newest due reports as missed once they are late", () => {
    const readings = [at("01:05")];
    // 02:05 is still within the grace period at 02:30.
    expect(missedReportTimes(readings, hourly, at("01:00"), at("02:30"))).toEqual([]);
    expect(iso(missedReportTimes(readings, hourly, at("01:00"), at("03:40")))).toEqual([
      "02:05",
      "03:05",
    ]);
  });

  it("accepts a report that comes a little late or early", () => {
    const readings = [at("01:05"), at("02:31"), at("03:30")];
    expect(missedReportTimes(readings, hourly, at("01:00"), at("04:00"))).toEqual([]);
  });

  it("steps on from each reading for a drifting station", () => {
    const drifting = { intervalMinutes: 60, minutes: null };
    const readings = [at("01:17"), at("02:20"), at("05:22")];
    expect(iso(missedReportTimes(readings, drifting, at("01:00"), at("07:00")))).toEqual([
      "03:20",
      "04:20",
      "06:22",
    ]);
  });

  it("misses nothing without a schedule or readings", () => {
    expect(missedReportTimes([at("01:05")], null, at("00:00"), at("09:00"))).toEqual([]);
    expect(missedReportTimes([], hourly, at("00:00"), at("09:00"))).toEqual([]);
  });
});
