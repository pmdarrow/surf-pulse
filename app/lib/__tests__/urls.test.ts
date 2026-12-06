import { DEFAULT_FAVOURITES, parseFavourites, serializeFavourites } from "../favourites";
import {
  favouritesPath,
  historyApiPath,
  mapPath,
  parseView,
  pathForDate,
  stationPath,
} from "../urls";

const harbour = { source: "environment_canada", stationId: "44258" };

describe("addresses", () => {
  it("gives every screen a bookmarkable address", () => {
    expect(favouritesPath()).toBe("/");
    expect(favouritesPath({ date: "2026-12-04" })).toBe("/?date=2026-12-04");
    expect(favouritesPath({ edit: true })).toBe("/?edit=1");
    expect(stationPath(harbour)).toBe("/stations/environment_canada/44258");
    expect(stationPath(harbour, { view: "table", date: "2026-12-04" })).toBe(
      "/stations/environment_canada/44258?view=table&date=2026-12-04"
    );
    expect(mapPath(null)).toBe("/map");
    expect(mapPath(harbour, { view: "table" })).toBe("/map/environment_canada/44258?view=table");
    expect(historyApiPath(harbour)).toBe("/api/history/environment_canada/44258");
  });

  it("leaves the default view and today out of the address", () => {
    expect(stationPath(harbour, { view: "chart", date: null })).toBe(
      "/stations/environment_canada/44258"
    );
    // The view only applies to an open station.
    expect(mapPath(null, { view: "table", date: "2026-12-04" })).toBe("/map?date=2026-12-04");
  });

  it("escapes station identifiers", () => {
    expect(stationPath({ source: "smart_atlantic", stationId: "a b/c" })).toBe(
      "/stations/smart_atlantic/a%20b%2Fc"
    );
  });

  it("changes the day while keeping the rest of the address", () => {
    expect(pathForDate("/map/ndbc/44011", "?view=table", "2026-12-04")).toBe(
      "/map/ndbc/44011?view=table&date=2026-12-04"
    );
    expect(pathForDate("/map/ndbc/44011", "?view=table&date=2026-12-04", null)).toBe(
      "/map/ndbc/44011?view=table"
    );
    expect(pathForDate("/", "?date=2026-12-04", null)).toBe("/");
  });

  it("defaults to charts", () => {
    expect(parseView("table")).toBe("table");
    expect(parseView(null)).toBe("chart");
    expect(parseView("anything")).toBe("chart");
  });
});

describe("favourites cookie", () => {
  const cookieValue = (keys: string[]) => serializeFavourites(keys).split(";")[0];

  it("round-trips an ordered list of stations", () => {
    const keys = ["environment_canada:CAOS", "environment_canada:44258"];
    expect(parseFavourites(`tz=America/Halifax; ${cookieValue(keys)}`)).toEqual(keys);
  });

  it("drops duplicates and stations that are not tracked", () => {
    const cookie = cookieValue([
      "environment_canada:44258",
      "environment_canada:44258",
      "nowhere:1",
    ]);
    expect(parseFavourites(cookie)).toEqual(["environment_canada:44258"]);
  });

  it("starts everyone with Halifax Harbour, Osborne Head and Western Head", () => {
    const defaults = [
      "environment_canada:44258",
      "environment_canada:CAOS",
      "environment_canada:CWWE",
    ];
    expect(DEFAULT_FAVOURITES).toEqual(defaults);
    expect(parseFavourites(null)).toEqual(defaults);
    expect(parseFavourites("tz=America/Halifax")).toEqual(defaults);
    // A damaged cookie is treated like a missing one.
    expect(parseFavourites("favs=%5Bnot-json")).toEqual(defaults);
    expect(parseFavourites("favs=%7B%7D")).toEqual(defaults);
  });

  it("keeps the list empty once a visitor has removed every station", () => {
    expect(parseFavourites(cookieValue([]))).toEqual([]);
  });
});
