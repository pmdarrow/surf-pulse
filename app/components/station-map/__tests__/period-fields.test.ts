import { describe, expect, it } from "vitest";
import type { StationHistory } from "@/routes/station-history";
import { periodFields } from "../StationHistoryCharts";

type Reading = StationHistory["readings"][number];
const reading = (periods: Partial<Reading>) =>
  ({ timestamp: "2026-12-08T10:00:00Z", ...periods }) as Reading;

describe("periodFields", () => {
  it("draws significant period solid and peak period dotted", () => {
    expect(
      periodFields([reading({ sigWavePeriodS: 9, peakWavePeriodS: 11, meanWavePeriodS: 7 })])
    ).toEqual({
      period: "sigWavePeriodS",
      period2: "peakWavePeriodS",
    });
  });

  it("draws peak period alone when there is no significant period", () => {
    expect(
      periodFields([reading({ meanWavePeriodS: 6 }), reading({ peakWavePeriodS: 9 })])
    ).toEqual({ period: "peakWavePeriodS" });
  });

  it("prefers the period of the biggest waves to mean period", () => {
    expect(periodFields([reading({ maxWavePeriodS: 10, meanWavePeriodS: 6 })])).toEqual({
      period: "maxWavePeriodS",
    });
  });

  it("uses the period of the biggest waves when there is no peak period", () => {
    expect(periodFields([reading({ sigWavePeriodS: 8, maxWavePeriodS: 10 })])).toEqual({
      period: "sigWavePeriodS",
      period2: "maxWavePeriodS",
    });
  });

  it("draws a lone period as the solid line", () => {
    expect(periodFields([reading({ maxWavePeriodS: 10 })])).toEqual({ period: "maxWavePeriodS" });
  });

  it("draws nothing for a station that reports no period", () => {
    expect(periodFields([reading({})])).toEqual({});
  });
});
