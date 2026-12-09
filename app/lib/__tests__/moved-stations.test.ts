import { describe, expect, it } from "vitest";
import { parseFavourites } from "../favourites";
import { currentStationKey, movedStationPath } from "../stations";

describe("stations that moved to NERACOOS", () => {
  it("follows the old NDBC keys to the new ones", () => {
    expect(currentStationKey("ndbc:44037")).toBe("neracoos:M01");
    expect(currentStationKey("ndbc:44034")).toBe("neracoos:I01");
    expect(currentStationKey("ndbc:44011")).toBe("ndbc:44011");
  });

  it("keeps favourites saved under the old keys", () => {
    const cookie = `favs=${encodeURIComponent(JSON.stringify(["ndbc:44037", "ndbc:44011", "neracoos:M01"]))}`;
    expect(parseFavourites(cookie)).toEqual(["neracoos:M01", "ndbc:44011"]);
  });

  it("sends old station, map and history addresses to the new ones", () => {
    expect(movedStationPath("/stations/ndbc/44037")).toBe("/stations/neracoos/M01");
    expect(movedStationPath("/map/ndbc/44034")).toBe("/map/neracoos/I01");
    expect(movedStationPath("/api/history/ndbc/44034/")).toBe("/api/history/neracoos/I01");
    expect(movedStationPath("/stations/ndbc/44011")).toBeNull();
    expect(movedStationPath("/stations/ndbc/44037/extra")).toBeNull();
  });
});
