import {
  LABEL_FADE_OUT_ZOOM,
  LABEL_MIN_SIZE_ZOOM,
  LABEL_FULL_SIZE_ZOOM,
  MIN_LABEL_SCALE,
  labelAppearance,
  visibleStationLabels,
  type StationLabelCandidate,
} from "../label-placement";

const viewport = { left: 0, top: 0, right: 1000, bottom: 700 };
const options = { viewport, zoom: LABEL_FULL_SIZE_ZOOM, selectedId: null };
function station(id: string, x: number, y: number, priority = 1): StationLabelCandidate {
  return {
    id,
    priority,
    label: { left: x - 60, right: x + 60, top: y - 45, bottom: y - 17 },
    position: { left: x - 9, right: x + 9, top: y - 9, bottom: y + 9 },
  };
}

describe("labelAppearance", () => {
  it("keeps the original maximum size and opacity at close zoom levels", () => {
    expect(labelAppearance(LABEL_FULL_SIZE_ZOOM)).toEqual({ scale: 1, opacity: 1 });
    expect(labelAppearance(20)).toEqual({ scale: 1, opacity: 1 });
  });

  it("shrinks continuously to the minimum before fading out", () => {
    const midway = labelAppearance((LABEL_MIN_SIZE_ZOOM + LABEL_FULL_SIZE_ZOOM) / 2);
    expect(midway.scale).toBeCloseTo((MIN_LABEL_SCALE + 1) / 2);
    expect(midway.opacity).toBe(1);
    expect(labelAppearance(LABEL_MIN_SIZE_ZOOM)).toEqual({ scale: MIN_LABEL_SCALE, opacity: 1 });
    expect(labelAppearance((LABEL_FADE_OUT_ZOOM + LABEL_MIN_SIZE_ZOOM) / 2)).toEqual({
      scale: MIN_LABEL_SCALE,
      opacity: 0.5,
    });
    expect(labelAppearance(LABEL_FADE_OUT_ZOOM)).toEqual({ scale: MIN_LABEL_SCALE, opacity: 0 });
    expect(labelAppearance(0)).toEqual({ scale: MIN_LABEL_SCALE, opacity: 0 });
  });

  it("reverses smoothly as zoom increases", () => {
    let previous = labelAppearance(LABEL_FADE_OUT_ZOOM - 1);
    for (let zoom = LABEL_FADE_OUT_ZOOM; zoom <= LABEL_FULL_SIZE_ZOOM + 1; zoom += 0.05) {
      const current = labelAppearance(zoom);
      expect(current.scale).toBeGreaterThanOrEqual(previous.scale);
      expect(current.opacity).toBeGreaterThanOrEqual(previous.opacity);
      previous = current;
    }
  });
});

describe("visibleStationLabels", () => {
  it("shows only positions below the fade-out zoom, except the selection", () => {
    const candidates = [station("a", 300, 300), station("b", 600, 300)];
    expect(
      visibleStationLabels(candidates, { ...options, zoom: LABEL_FADE_OUT_ZOOM - 0.1 }).size
    ).toBe(0);
    expect([
      ...visibleStationLabels(candidates, {
        ...options,
        zoom: LABEL_FADE_OUT_ZOOM - 0.1,
        selectedId: "b",
      }),
    ]).toEqual(["b"]);
  });

  it("keeps labels available throughout the fade-in range", () => {
    expect([
      ...visibleStationLabels([station("a", 300, 300)], {
        ...options,
        zoom: (LABEL_FADE_OUT_ZOOM + LABEL_MIN_SIZE_ZOOM) / 2,
      }),
    ]).toEqual(["a"]);
  });

  it("hides colliding labels and reveals both when zoom separates their positions", () => {
    expect([
      ...visibleStationLabels([station("a", 300, 300), station("b", 400, 300)], options),
    ]).toEqual(["a"]);
    expect([
      ...visibleStationLabels([station("a", 300, 300), station("b", 500, 300)], options),
    ]).toEqual(["a", "b"]);
  });

  it("reserves space for the selected station before other labels", () => {
    const candidates = [station("a", 300, 300, 0), station("b", 400, 300, 2)];
    expect([...visibleStationLabels(candidates, { ...options, selectedId: "b" })]).toEqual(["b"]);
  });

  it("allows a little overlap while keeping other station dots uncovered", () => {
    expect([
      ...visibleStationLabels([station("a", 300, 300), station("b", 410, 300)], options),
    ]).toEqual(["a", "b"]);
    const candidates = [station("a", 300, 300), station("b", 300, 270)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["b"]);
  });

  it("allows clipped labels while avoiding map controls", () => {
    const candidates = [station("edge", 20, 300), station("control", 300, 300)];
    expect([
      ...visibleStationLabels(candidates, {
        ...options,
        obstacles: [{ left: 240, right: 360, top: 250, bottom: 290 }],
      }),
    ]).toEqual(["edge"]);
  });

  it("keeps labels crossing any viewport edge", () => {
    const candidates = [
      station("left", 20, 300),
      station("right", 980, 300),
      station("top", 500, 20),
      station("bottom", 700, 710),
    ];
    expect([...visibleStationLabels(candidates, options)]).toEqual([
      "bottom",
      "left",
      "right",
      "top",
    ]);
  });

  it("keeps an on-screen label even when its station dot is outside the viewport", () => {
    const candidates = [station("clipped", -20, 300), station("offscreen", -300, 500)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["clipped"]);
  });

  it("uses stable priority regardless of input order", () => {
    const candidates = [station("wind", 300, 300, 1), station("buoy", 400, 300, 0)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["buoy"]);
    expect([...visibleStationLabels([...candidates].reverse(), options)]).toEqual(["buoy"]);
  });
});
