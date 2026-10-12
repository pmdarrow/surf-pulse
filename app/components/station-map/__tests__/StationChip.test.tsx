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

  it("shows both buoy readings and highlights the selected chip without a pin or pointer", () => {
    const html = renderToStaticMarkup(<StationChip station={buoy} units={units} />);
    expect(html).toContain('data-station-layout="full"');
    expect(html).toContain('data-station-wind="reading"');
    expect(html).toContain("data-station-waves");
    expect(html).not.toContain("data-station-position");
    expect(html).not.toContain("data-station-pointer");
    const selectedHtml = renderToStaticMarkup(
      <StationChip station={buoy} units={units} selected />
    );
    expect(selectedHtml).not.toContain("data-station-position");
    expect(selectedHtml).not.toContain("data-station-pointer");
    expect(selectedHtml).toContain("data-station-name");
    expect(selectedHtml).toContain("Test buoy");
    expect(selectedHtml).toContain("shadow-station-chip-selected");
  });

  it.each([
    { compact: true, labelVisible: true },
    { compact: true, labelVisible: false },
    { compact: false, labelVisible: false },
  ])("selects a buoy's full wind and wave readings from %o", (normalLayout) => {
    const html = renderToStaticMarkup(
      <StationChip station={buoy} units={units} {...normalLayout} selected />
    );
    expect(html).toContain('data-station-layout="full"');
    expect(html).toContain('data-station-presentation="chip"');
    expect(html).toContain('data-station-wind="reading"');
    expect(html).not.toContain('data-station-wind="measurement"');
    expect(html).toContain("data-station-waves");
    expect(html).toContain("data-station-name");
    expect(html).not.toContain("data-station-position");
  });

  it("reveals a selected wind station even when its normal reading is hidden", () => {
    const html = renderToStaticMarkup(
      <StationChip
        station={{ ...buoy, kind: "wind", swell: null }}
        units={units}
        compact
        labelVisible={false}
        selected
      />
    );
    expect(html).toContain('data-station-presentation="chip"');
    expect(html).toContain('data-station-wind="reading"');
    expect(html).not.toContain("data-station-position");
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
