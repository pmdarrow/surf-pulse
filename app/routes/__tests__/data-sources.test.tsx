import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { StationCredit } from "@/components/StationCredit";
import { TRACKED_STATIONS } from "@/lib/stations";
import { dataSourcesPath } from "@/lib/urls";
import DataSources, { loader as sourcesLoader } from "../data-sources";
import { loader as historyLoader } from "../station-history";

function args(path: string, rows: string[][] = []) {
  const DB = { prepare: () => ({ bind: () => ({ raw: async () => rows }) }) };
  return {
    request: new Request("https://surfpulse.app" + path, {
      headers: { Cookie: "tz=America/Halifax" },
    }),
    context: { get: () => ({ env: { DB } }) },
  };
}

describe("station credits", () => {
  it("links every tracked station to a provider section even without a station URL or readings", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DataSources loaderData={{ candhis: null }} />
      </MemoryRouter>
    );
    expect(html).not.toContain("Last retrieved");
    expect(html).toContain("Data provided by ECCC. All rights reserved.");
    expect(html).toContain("https://creativecommons.org/licenses/by/4.0/");
    for (const station of TRACKED_STATIONS) {
      const credit = renderToStaticMarkup(
        <MemoryRouter>
          <StationCredit station={{ ...station, webUrl: null }} />
        </MemoryRouter>
      );
      expect(credit).toContain(`href="${dataSourcesPath(station.source)}"`);
      expect(html).toContain(`id="${station.source}"`);
      if (station.source === "smart_atlantic") {
        expect(html).toContain(`/erddap/info/${station.stationId}/index.html`);
      }
    }
  });

  it("keeps the external station link alongside the credit", () => {
    const webUrl = "https://mariners.neracoos.org/platform/M01";
    const credit = renderToStaticMarkup(
      <MemoryRouter>
        <StationCredit station={{ source: "neracoos", stationId: "M01", webUrl }} />
      </MemoryRouter>
    );
    expect(credit).toContain(`href="${webUrl}"`);
    expect(credit).toContain('href="/data-sources#neracoos"');
  });

  it("distinguishes the Candhis observation date from the retrieval date in local time", async () => {
    const request = args("/data-sources", [["2026-11-03T03:30:00Z", "2026-11-03T04:10:00Z"]]);
    const data = await sourcesLoader(request as unknown as Parameters<typeof sourcesLoader>[0]);
    expect(data.candhis).toEqual({ observed: "Nov 2, 2026", fetched: "Nov 3, 2026" });
  });

  it.each(["", "?before=2026-11-02", "?until=2026-11-02", "?start=2026-11-01&end=2026-11-02"])(
    "links history responses to the provider without changing the JSON format (%s)",
    async (search) => {
      const response = await historyLoader({
        ...args("/api/history/ndbc/44011" + search),
        params: { source: "ndbc", stationId: "44011" },
      } as unknown as Parameters<typeof historyLoader>[0]);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Link")).toContain('</data-sources#ndbc>; rel="describedby"');
      expect(await response.json()).toMatchObject({ readings: [], nextBefore: null });
    }
  );
});
