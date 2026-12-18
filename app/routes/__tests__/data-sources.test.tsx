import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { StationCredit } from "@/components/StationCredit";
import { StationHistoryView } from "@/components/station-map/StationHistoryView";
import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { toMapStation } from "@/lib/station-map";
import { findTrackedStation, TRACKED_STATIONS } from "@/lib/stations";
import { dataSourcesPath } from "@/lib/urls";
import AppLayout from "../app-layout";
import DataSources, { loader as sourcesLoader } from "../data-sources";
import Favourites from "../favourites";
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

function renderSources(candhis: { observed: string; fetched: string } | null = null) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <DataSources loaderData={{ candhis }} />
    </MemoryRouter>
  );
}

describe("station credits", () => {
  it.each(["/", "/?edit=1"])("links to credits once below My stations (%s)", (path) => {
    const station = toMapStation(
      {
        source: "environment_canada",
        stationId: "CAOS",
        displayName: "Osborne Head",
        fallback: { latitude: 44.6, longitude: -63.4, stationType: "land" },
      },
      undefined,
      [],
      new Date()
    )!;
    const favourites = [station.id];
    const viewDate = { date: null, today: "2026-12-08", timeZone: "America/Halifax" };
    const layout = { favourites, preferences: DEFAULT_PREFERENCES, stationView: "chart" as const };
    const list = { favourites, stations: [station], viewDate };
    const match = { params: {}, pathname: "/", handle: undefined };
    const matches: Parameters<typeof Favourites>[0]["matches"] = [
      { ...match, id: "root", loaderData: undefined },
      { ...match, id: "routes/app-layout", loaderData: layout },
      { ...match, id: "routes/favourites", loaderData: list },
    ];
    const router = createMemoryRouter(
      [
        {
          element: <AppLayout params={{}} matches={matches} loaderData={layout} />,
          children: [
            {
              index: true,
              element: <Favourites params={{}} matches={matches} loaderData={list} />,
            },
          ],
        },
      ],
      { initialEntries: [path] }
    );
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    expect(html).toContain("Osborne Head");
    expect(html).not.toMatch(/DND|ECCC/);
    expect(html.match(/href="\/data-sources"/g)).toHaveLength(1);
  });

  it("links every tracked station to a provider section even without a station URL or readings", () => {
    const html = renderSources();
    expect(html).not.toContain("Latest reading");
    expect(html).toContain("Data provided by ECCC. All rights reserved.");
    expect(html).toContain("https://creativecommons.org/licenses/by/4.0/");
    for (const station of TRACKED_STATIONS) {
      const credit = renderToStaticMarkup(
        <MemoryRouter>
          <StationCredit station={{ ...station, webUrl: null }} />
        </MemoryRouter>
      );
      expect(credit).toContain(`href="${dataSourcesPath(station.source)}"`);
      expect(credit).toContain(station.stationId);
      expect(credit).not.toContain('target="_blank"');
      expect(html).toContain(`id="${station.source}"`);
      if (station.source === "smart_atlantic") {
        expect(html).toContain(`/erddap/info/${station.stationId}/index.html`);
      }
    }
  });

  it("keeps partner credits, licence notices and optional terms visible without expanding datasets", () => {
    const html = renderSources().replace(/<details>.*?<\/details>/gs, "");
    for (const notice of [
      "Department of National Defence (DND)",
      "NAV CANADA",
      "Fisheries and Oceans Canada",
      "Data Server End-use Licence",
      "Open Government Licence – Canada",
      "Xeos Technologies",
      "Canadian Coast Guard",
      "Marine Institute",
      "converts units and adjusts directional measurements",
      "DTAM 975 and Cerema",
      "University of Maine",
      "NOAA National Data Buoy Center",
      "public domain unless otherwise indicated",
    ]) {
      expect(html).toContain(notice);
    }
    for (const url of [
      "https://www.smartatlantic.ca/terms.html",
      "https://www.data.gouv.fr/pages/legal/licences/etalab-2-0",
      "https://candhis.cerema.fr/doc/01_Utilisation.fr.pdf",
      "https://data.neracoos.org/erddap/legal.html",
      "https://www.weather.gov/disclaimer",
    ]) {
      expect(html).toContain(`href="${url}"`);
    }
  });

  it.each([
    { view: "chart", fill: false },
    { view: "chart", fill: true },
    { view: "table", fill: false },
    { view: "table", fill: true },
  ] as const)("puts both links in the $view footer (fill=$fill)", ({ view, fill }) => {
    const end = "2026-12-08T16:00:00Z";
    const buoy = findTrackedStation("neracoos", "M01")!;
    const station = toMapStation(buoy, undefined, [], new Date(end))!;
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <StationHistoryView
          station={station}
          units={DEFAULT_PREFERENCES}
          view={view}
          fill={fill}
          initialHistory={{ start: "2026-12-06T16:00:00Z", end, readings: [], nextBefore: null }}
        />
      </MemoryRouter>
    );
    const footer = html.match(/<footer[^>]*>(.*?)<\/footer>/s)?.[1];
    expect(footer).toContain("University of Maine via NERACOOS");
    expect(footer).toContain('href="/data-sources#neracoos"');
    expect(footer).toContain('href="https://mariners.neracoos.org/platform/M01"');
  });

  it("distinguishes the Candhis observation date from the retrieval date in local time", async () => {
    const request = args("/data-sources", [["2026-11-03T03:30:00Z", "2026-11-03T04:10:00Z"]]);
    const data = await sourcesLoader(request as unknown as Parameters<typeof sourcesLoader>[0]);
    expect(data.candhis).toEqual({ observed: "Nov 2, 2026", fetched: "Nov 3, 2026" });
    expect(renderSources(data.candhis)).toContain("taken on Nov 2, 2026, retrieved on Nov 3, 2026");
  });

  it("shows the date once when the Candhis reading was taken and retrieved the same day", () => {
    const date = "Nov 2, 2026";
    const html = renderSources({ observed: date, fetched: date });
    expect(html).toContain(`taken and retrieved on ${date}`);
    expect(html.match(/Nov 2, 2026/g)).toHaveLength(1);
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
