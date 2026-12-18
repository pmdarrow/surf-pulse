import { describe, expect, it } from "vitest";
import { historyFetcher, historyInsertSql } from "../import-history";

describe("historyInsertSql", () => {
  it("adds readings, only filling a stored row's empty ones, and skips empty readings", () => {
    const { sql, rows } = historyInsertSql(
      [
        {
          stationId: "O'Brien",
          source: "ndbc",
          timestamp: new Date("2025-07-01T00:00:00Z"),
          sigWaveHeightM: 1.5,
        },
        { stationId: "44011", source: "ndbc", timestamp: new Date("2025-07-01T00:10:00Z") },
        { stationId: "44011", source: "ndbc", sigWaveHeightM: 1 },
      ],
      "2026-01-01T00:00:00.000Z"
    );

    expect(rows).toBe(1);
    expect(sql).toMatch(/^INSERT INTO observations \(station_id,source,timestamp,/);
    expect(sql).toContain("'O''Brien','ndbc','2025-07-01T00:00:00.000Z',NULL");
    expect(sql).toContain(",1.5,");
    expect(sql).toContain(
      "'2026-01-01T00:00:00.000Z')\nON CONFLICT (station_id, source, timestamp)"
    );
    expect(sql).toContain(
      "sig_wave_height_m = COALESCE(observations.sig_wave_height_m, excluded.sig_wave_height_m)"
    );
    expect(sql).toContain("(observations.sea_temp_c IS NULL AND excluded.sea_temp_c IS NOT NULL)");
    expect(sql).not.toContain("scraped_at = ");
    expect(sql).not.toContain("timestamp = ");
  });

  it("splits large imports into several statements", () => {
    const list = Array.from({ length: 250 }, (_, i) => ({
      stationId: "44011",
      source: "ndbc" as const,
      timestamp: new Date(Date.UTC(2025, 0, 1, 0, i)),
      sigWaveHeightM: 1,
    }));
    expect(historyInsertSql(list).sql.match(/INSERT INTO/g)).toHaveLength(3);
  });
});

describe("historyFetcher", () => {
  it("has no archive for Luna Ocean buoys", () => {
    expect(historyFetcher({ source: "luna_ocean", stationId: "SPOT-1285" })).toBeNull();
    expect(historyFetcher({ source: "ndbc", stationId: "44011" })).toBeTypeOf("function");
  });
});
