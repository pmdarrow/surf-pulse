import { minimumStationPan } from "../selection-pan";

const viewport = { left: 0, top: 0, right: 800, bottom: 600 };
const details = { left: 12, top: 340, right: 300, bottom: 588 };

describe("minimumStationPan", () => {
  it("leaves stations that already clear the popover in place", () => {
    expect(
      minimumStationPan({ left: 100, top: 260, right: 220, bottom: 320 }, details, viewport)
    ).toEqual([0, 0]);
    expect(
      minimumStationPan({ left: 308, top: 400, right: 440, bottom: 460 }, details, viewport)
    ).toEqual([0, 0]);
  });

  it("moves just above the popover when that is the closest available edge", () => {
    expect(
      minimumStationPan({ left: 100, top: 310, right: 220, bottom: 360 }, details, viewport)
    ).toEqual([0, -28]);
  });

  it("moves sideways when it is shorter than moving above a desktop popover", () => {
    expect(
      minimumStationPan({ left: 290, top: 480, right: 430, bottom: 530 }, details, viewport)
    ).toEqual([18, 0]);
  });

  it("moves above a mobile popover instead of pushing the station offscreen", () => {
    expect(
      minimumStationPan(
        { left: 240, top: 480, right: 360, bottom: 530 },
        { ...details, right: 388 },
        { ...viewport, right: 400 }
      )
    ).toEqual([0, -198]);
  });

  it("can clear the left or bottom edge when there is room there", () => {
    const centeredDetails = { left: 300, top: 200, right: 500, bottom: 400 };
    expect(
      minimumStationPan({ left: 260, top: 260, right: 310, bottom: 310 }, centeredDetails, viewport)
    ).toEqual([-18, 0]);
    expect(
      minimumStationPan({ left: 360, top: 390, right: 410, bottom: 440 }, centeredDetails, viewport)
    ).toEqual([0, 18]);
  });

  it("also brings a clipped chip inside the visible map during the pan", () => {
    expect(
      minimumStationPan({ left: -10, top: 310, right: 110, bottom: 360 }, details, viewport)
    ).toEqual([18, -28]);
  });

  it.each([
    {
      edge: "left",
      station: { left: -10, top: 100, right: 110, bottom: 150 },
      pan: [18, 0],
    },
    {
      edge: "right",
      station: { left: 720, top: 100, right: 810, bottom: 150 },
      pan: [-18, 0],
    },
    {
      edge: "top",
      station: { left: 400, top: -10, right: 520, bottom: 40 },
      pan: [0, 18],
    },
    {
      edge: "bottom",
      station: { left: 400, top: 550, right: 520, bottom: 610 },
      pan: [0, -18],
    },
    {
      edge: "corner",
      station: { left: -10, top: -20, right: 110, bottom: 30 },
      pan: [18, 28],
    },
  ])(
    "brings a station clipped at the $edge into view without popover overlap",
    ({ station, pan }) => {
      expect(minimumStationPan(station, details, viewport)).toEqual(pan);
    }
  );

  it("avoids the popover if bringing a station onscreen would put it behind the card", () => {
    expect(
      minimumStationPan(
        { left: 798, top: 400, right: 858, bottom: 450 },
        { ...details, right: 788 },
        viewport
      )
    ).toEqual([-66, -118]);
  });

  it("keeps the selected name inside a map that starts below the page header", () => {
    expect(
      minimumStationPan({ left: 400, top: 40, right: 520, bottom: 90 }, details, {
        ...viewport,
        top: 60,
      })
    ).toEqual([0, 28]);
  });

  it("avoids a pan when there is no space to display the station", () => {
    expect(
      minimumStationPan({ left: 100, top: 400, right: 220, bottom: 450 }, viewport, viewport)
    ).toEqual([0, 0]);
  });
});
