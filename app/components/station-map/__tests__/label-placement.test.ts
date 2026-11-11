import {
  LABEL_MIN_SIZE_ZOOM,
  LABEL_FULL_SIZE_ZOOM,
  MIN_LABEL_SCALE,
  labelAppearance,
  labelZoomState,
  visibleStationLabels,
  type StationLabelCandidate,
} from "../label-placement";

function station(id: string, x: number, y: number, width = 120): StationLabelCandidate {
  return {
    id,
    label: { left: x - width / 2, right: x + width / 2, top: y - 14, bottom: y + 14 },
    dot: { left: x - 4, right: x + 4, top: y - 4, bottom: y + 4 },
  };
}

describe("labelAppearance", () => {
  it("uses full size at close zoom levels", () => {
    expect(labelAppearance(LABEL_FULL_SIZE_ZOOM)).toEqual({ scale: 1 });
    expect(labelAppearance(20)).toEqual({ scale: 1 });
  });

  it("keeps chips readable at distant zoom levels", () => {
    const midway = labelAppearance((LABEL_MIN_SIZE_ZOOM + LABEL_FULL_SIZE_ZOOM) / 2);
    expect(midway.scale).toBeCloseTo((MIN_LABEL_SCALE + 1) / 2);
    expect(labelAppearance(LABEL_MIN_SIZE_ZOOM)).toEqual({ scale: MIN_LABEL_SCALE });
    expect(labelAppearance(0)).toEqual({ scale: MIN_LABEL_SCALE });
  });

  it("grows smoothly to full size as zoom increases", () => {
    let previous = labelAppearance(0);
    for (let zoom = 0; zoom <= LABEL_FULL_SIZE_ZOOM + 1; zoom += 0.05) {
      const current = labelAppearance(zoom);
      expect(current.scale).toBeGreaterThanOrEqual(previous.scale);
      previous = current;
    }
  });
});

describe("visibleStationLabels", () => {
  it.each([
    [119.5, 0],
    [0, 27.5],
    [0, 0],
  ])("hides both pills when they overlap at an offset of (%s, %s)", (x, y) => {
    const candidates = [station("a", 0, 0), station("b", x, y)];
    expect(visibleStationLabels(candidates)).toEqual(new Set());
    expect(visibleStationLabels([...candidates].reverse())).toEqual(new Set());
  });

  it("shows both pills as soon as their bounds separate or touch", () => {
    const a = station("a", 0, 0);
    expect(visibleStationLabels([a, station("b", 120, 0)])).toEqual(new Set(["a", "b"]));
    expect(visibleStationLabels([a, station("b", 0, 28)])).toEqual(new Set(["a", "b"]));
  });

  it("checks the full width of a wind and wave pill", () => {
    const buoy = station("buoy", 0, 0, 200);
    expect(visibleStationLabels([buoy, station("wind", 150, 0)])).toEqual(new Set());
    expect(visibleStationLabels([buoy, station("wind", 160, 0)])).toEqual(
      new Set(["buoy", "wind"])
    );
  });

  it("shows only isolated pills when several stations overlap in a row", () => {
    const candidates = [
      station("a", 0, 0),
      station("b", 100, 0),
      station("c", 200, 0),
      station("isolated", 400, 0),
    ];
    expect(visibleStationLabels(candidates)).toEqual(new Set(["isolated"]));
  });

  it("shows Lunenburg when the Halifax pills would cover neighboring dots", () => {
    const candidates = [
      station("Lunenburg", 0, 20, 62),
      station("Halifax Harbour", 91, 0, 156),
      station("Halifax Kootenay", 76, -12, 62),
      station("Osborne Head", 89, -16, 70),
    ];
    expect(visibleStationLabels(candidates)).toEqual(new Set(["Lunenburg"]));
    expect(visibleStationLabels([...candidates].reverse())).toEqual(new Set(["Lunenburg"]));
  });

  it("keeps a visible pill open as a wider neighbor becomes eligible during zoom-in", () => {
    const candidates = (distance: number) => [
      station("wind", 0, 0, 62),
      station("buoy", distance, 0, 156),
    ];
    const zoomedOut = visibleStationLabels(candidates(75));
    expect(zoomedOut).toEqual(new Set(["wind"]));
    const intermediate = visibleStationLabels(candidates(90), {
      previousVisible: zoomedOut,
      zoomDirection: "in",
    });
    expect(intermediate).toEqual(zoomedOut);
    expect(
      visibleStationLabels(candidates(110), {
        previousVisible: intermediate,
        zoomDirection: "in",
      })
    ).toEqual(new Set(["wind", "buoy"]));
  });

  it("keeps pills collapsed through a pause and a small bounce during zoom-out", () => {
    let zoomState: ReturnType<typeof labelZoomState> | undefined;
    let previousVisible: Set<string> | undefined;
    const frame = (distance: number) => {
      zoomState = labelZoomState(6 + Math.log2(distance / 110), zoomState);
      previousVisible = visibleStationLabels(
        [station("wind", 0, 0, 62), station("buoy", distance, 0, 156)],
        { previousVisible, zoomDirection: zoomState.direction }
      );
      return previousVisible;
    };

    expect(frame(110)).toEqual(new Set(["wind", "buoy"]));
    expect(frame(100).size).toBe(0);
    expect(frame(70).size).toBe(0);
    expect(frame(70).size).toBe(0);
    expect(frame(71).size).toBe(0);
    expect(frame(73).size).toBe(0);
    expect(frame(75)).toEqual(new Set(["wind"]));

    expect(frame(110)).toEqual(new Set(["wind", "buoy"]));
    expect(frame(107)).toEqual(new Set(["wind", "buoy"]));
    expect(frame(100).size).toBe(0);
  });

  it("preserves visibility when panning carries stations offscreen", () => {
    const candidates = [station("a", 0, 0), station("b", 100, 0), station("c", 400, 0)];
    const translate = ({ left, right, top, bottom }: StationLabelCandidate["label"]) => ({
      left: left - 1500,
      right: right - 1500,
      top: top + 600,
      bottom: bottom + 600,
    });
    const shifted = candidates.map(({ id, label, dot }) => ({
      id,
      label: translate(label),
      dot: translate(dot),
    }));
    expect(visibleStationLabels(candidates)).toEqual(new Set(["c"]));
    expect(visibleStationLabels(shifted)).toEqual(new Set(["c"]));
  });
});
