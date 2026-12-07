import { renderToStaticMarkup } from "react-dom/server";
import { StationChip } from "../StationChip";
import type { ChipUnits, StationChipData } from "../types";

const units: ChipUnits = { windSpeed: "knots", waveHeight: "feet" };
const buoy: StationChipData = {
  id: "buoy",
  name: "Test buoy",
  kind: "buoy",
  wind: { speedKmh: 30, gustKmh: 40, dirDeg: 90 },
  swell: { heightM: 2, periodS: 12, dirDeg: 180 },
};

describe("StationChip readings", () => {
  it("shows wind and waves on an unselected buoy pill", () => {
    const html = renderToStaticMarkup(<StationChip station={buoy} units={units} />);
    expect(html).toContain('data-station-presentation="chip"');
    expect(html).toContain("data-station-wind");
    expect(html).toContain("data-station-waves");
    expect(html).toContain("12s");
    expect(html).not.toContain("data-station-position");
  });

  it("colours the wind section lavender and the wave section and collapsed buoy blue", () => {
    const render = (labelVisible: boolean) =>
      renderToStaticMarkup(
        <StationChip station={buoy} units={units} labelVisible={labelVisible} />
      );

    const pill = render(true);
    expect(pill).toMatch(/data-station-wind="true"[^>]*background:var\(--wind-fill\)/);
    expect(pill).toMatch(/data-station-waves="true"[^>]*background:var\(--wave-fill\)/);
    expect(render(false)).toMatch(/data-station-surface="true"[^>]*background:var\(--wave-fill\)/);
  });

  it("marks a favourite with a star", () => {
    const html = (favourite: boolean) =>
      renderToStaticMarkup(<StationChip station={buoy} units={units} favourite={favourite} />);
    expect(html(true)).toContain("data-station-favourite");
    expect(html(false)).not.toContain("data-station-favourite");
  });

  it.each(["wind", "buoy"] as const)("shows a wind-only pill when a %s has no waves", (kind) => {
    const html = renderToStaticMarkup(
      <StationChip station={{ ...buoy, kind, swell: null }} units={units} />
    );
    expect(html).toContain('data-station-presentation="chip"');
    expect(html).toContain("data-station-wind");
    expect(html).not.toContain("data-station-waves");
  });

  it("shows waves when a buoy has no wind readings", () => {
    const html = renderToStaticMarkup(
      <StationChip station={{ ...buoy, wind: null }} units={units} />
    );
    expect(html).toContain("data-station-waves");
    expect(html).not.toContain("data-station-wind");
  });

  it("uses a dot when the full pill does not fit", () => {
    const html = renderToStaticMarkup(
      <StationChip station={buoy} units={units} labelVisible={false} />
    );
    expect(html).toContain('data-station-presentation="dot"');
    expect(html).toContain('data-station-label="true" aria-hidden="true"');
    expect(html).toContain("data-station-position");
    expect(html).not.toContain("data-station-pointer");
  });

  it.each([true, false])(
    "highlights both readings on selection when labelVisible is %s",
    (labelVisible) => {
      const html = renderToStaticMarkup(
        <StationChip station={buoy} units={units} labelVisible={labelVisible} selected />
      );
      expect(html).toContain('data-station-presentation="chip"');
      expect(html).toContain("data-station-wind");
      expect(html).toContain("data-station-waves");
      expect(html).toContain("data-station-name");
      expect(html).toContain("Test buoy");
      expect(html).toContain("shadow-station-chip-selected");
      expect(html).not.toContain("data-station-position");
      expect(html).not.toContain("data-station-pointer");
    }
  );
});
