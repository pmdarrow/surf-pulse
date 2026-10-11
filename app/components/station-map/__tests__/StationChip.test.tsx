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

describe("StationChip layouts", () => {
  it("shows only swell readings for compact buoys, without a pin", () => {
    const html = renderToStaticMarkup(<StationChip station={buoy} units={units} compact />);
    expect(html).toContain('data-station-layout="compact"');
    expect(html).toContain("data-station-waves");
    expect(html).toContain("12s");
    expect(html).not.toContain('data-station-wind="reading"');
    expect(html).toContain('data-station-wind="measurement" aria-hidden="true"');
    expect(html).not.toContain("data-station-position");
    const crowded = renderToStaticMarkup(
      <StationChip station={buoy} units={units} compact labelVisible={false} />
    );
    expect(crowded).toContain("data-station-position");
    expect(crowded).not.toContain("data-station-pointer");
  });

  it("shows only wind readings for compact land stations", () => {
    const html = renderToStaticMarkup(
      <StationChip station={{ ...buoy, kind: "wind", swell: null }} units={units} compact />
    );
    expect(html).toContain('data-station-wind="reading"');
    expect(html).not.toContain('data-station-wind="measurement"');
    expect(html).not.toContain("data-station-waves");
    expect(html).not.toContain("data-station-position");
    const crowded = renderToStaticMarkup(
      <StationChip
        station={{ ...buoy, kind: "wind", swell: null }}
        units={units}
        compact
        labelVisible={false}
      />
    );
    expect(crowded).toContain("data-station-position");
  });

  it("shows both buoy readings and reveals the pin and pointer only when selected", () => {
    const html = renderToStaticMarkup(<StationChip station={buoy} units={units} />);
    expect(html).toContain('data-station-layout="full"');
    expect(html).toContain('data-station-wind="reading"');
    expect(html).toContain("data-station-waves");
    expect(html).not.toContain("data-station-position");
    expect(html).not.toContain("data-station-pointer");
    const selectedHtml = renderToStaticMarkup(
      <StationChip station={buoy} units={units} selected />
    );
    expect(selectedHtml).toContain("data-station-position");
    expect(selectedHtml).toContain('data-station-pointer="true"');
  });

  it("keeps missing wave readings as placeholders rather than substituting wind", () => {
    const html = renderToStaticMarkup(
      <StationChip station={{ ...buoy, swell: null }} units={units} compact />
    );
    expect(html).toContain("data-station-waves");
    expect(html).not.toContain('data-station-wind="reading"');
    const fullHtml = renderToStaticMarkup(
      <StationChip station={{ ...buoy, swell: null }} units={units} />
    );
    expect(fullHtml).toContain("data-station-waves");
    expect(fullHtml).toContain('data-station-wind="reading"');
  });

  it("does not measure wind when a buoy has no wind readings", () => {
    const html = renderToStaticMarkup(
      <StationChip station={{ ...buoy, wind: null }} units={units} compact />
    );
    expect(html).toContain("data-station-waves");
    expect(html).not.toContain("data-station-wind");
  });
});
