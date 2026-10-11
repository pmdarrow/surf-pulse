import {
  LABEL_MIN_SIZE_ZOOM,
  LABEL_FULL_SIZE_ZOOM,
  MIN_LABEL_SCALE,
  labelAppearance,
  stationLabelPriority,
  stationLabelLayouts,
  type StationLabelCandidate,
  type StationLabelLayout,
} from "../label-placement";

const options = { selectedId: null };
function visibleStationLabels(...args: Parameters<typeof stationLabelLayouts>) {
  return new Set(stationLabelLayouts(...args).keys());
}

function station(id: string, x: number, y: number, priority = 1): StationLabelCandidate {
  return {
    id,
    kind: "wind",
    priority,
    label: { left: x - 60, right: x + 60, top: y - 14, bottom: y + 14 },
    position: { left: x - 12, right: x + 12, top: y - 12, bottom: y + 12 },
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

describe("stationLabelLayouts", () => {
  const buoy = (id: string, x: number, y: number, priority = 0): StationLabelCandidate => ({
    ...station(id, x, y, priority),
    kind: "buoy",
    label: { left: x - 40, right: x + 40, top: y - 14, bottom: y + 14 },
    fullLabel: { left: x - 100, right: x + 100, top: y - 14, bottom: y + 14 },
  });

  it("adds buoy wind when the full chip fits alongside land readings", () => {
    expect([
      ...stationLabelLayouts([buoy("buoy", 300, 300), station("wind", 300, 240, 10)], options),
    ]).toEqual([
      ["buoy", "full"],
      ["wind", "compact"],
    ]);
  });

  it("keeps a buoy compact rather than displacing a neighboring wind reading", () => {
    expect([
      ...stationLabelLayouts([buoy("buoy", 300, 300), station("wind", 420, 300, 10)], options),
    ]).toEqual([
      ["buoy", "compact"],
      ["wind", "compact"],
    ]);
  });

  it("keeps an expanded buoy's space when a land reading becomes visible", () => {
    let previousLayouts = stationLabelLayouts([buoy("buoy", 300, 300)], options);
    for (const x of [420, 430, 440, 450, 460]) {
      previousLayouts = stationLabelLayouts([buoy("buoy", 300, 300), station("wind", x, 300, 10)], {
        ...options,
        previousLayouts,
      });
      expect(previousLayouts.get("buoy")).toBe("full");
    }
    expect(previousLayouts.has("wind")).toBe(true);
  });

  it("does not re-expand a collapsed buoy as other chips disappear while zooming out", () => {
    let previousLayouts = stationLabelLayouts(
      [buoy("buoy", 300, 300), { ...station("waves", 500, 300, 1), kind: "buoy" }],
      options
    );
    previousLayouts = stationLabelLayouts(
      [buoy("buoy", 300, 300), { ...station("waves", 440, 300, 1), kind: "buoy" }],
      { ...options, previousLayouts, zoomDirection: "out" }
    );
    expect(previousLayouts.get("buoy")).toBe("compact");
    previousLayouts = stationLabelLayouts([buoy("buoy", 300, 300)], {
      ...options,
      previousLayouts,
      zoomDirection: "out",
    });
    expect(previousLayouts.get("buoy")).toBe("compact");
    expect(
      stationLabelLayouts([buoy("buoy", 300, 300)], {
        ...options,
        previousLayouts,
        zoomDirection: "in",
      }).get("buoy")
    ).toBe("full");
  });

  it("removes Halifax wind detail without revealing Osborne Head during zoom-out", () => {
    const candidates = (distance: number) => [
      buoy("harbour", 300, 300),
      station("environment_canada:CAHK", 300 - 60 * distance, 300 - 60 * distance, 10),
      station("environment_canada:CAOS", 300 + 20 * distance, 300 - 75 * distance, 26),
    ];
    let previousLayouts = stationLabelLayouts(candidates(1), options);
    expect(previousLayouts.has("environment_canada:CAHK")).toBe(true);
    expect(previousLayouts.has("environment_canada:CAOS")).toBe(false);
    const detailLevel = (layout: StationLabelLayout | undefined) =>
      layout === "full" ? 2 : layout === "compact" ? 1 : 0;

    for (const distance of [0.8, 0.6, 0.4, 0.25, 0.15, 0.08]) {
      const next = stationLabelLayouts(candidates(distance), {
        ...options,
        previousLayouts,
        zoomDirection: "out",
      });
      expect(next.has("environment_canada:CAOS")).toBe(false);
      for (const [id, layout] of next) {
        expect(previousLayouts.has(id)).toBe(true);
        expect(detailLevel(layout)).toBeLessThanOrEqual(detailLevel(previousLayouts.get(id)));
      }
      previousLayouts = next;
    }
    expect(previousLayouts.has("environment_canada:CAHK")).toBe(false);
  });

  it("keeps hidden wind and wave chips as dots until zooming back in", () => {
    const candidates = [buoy("buoy", 300, 300), station("wind", 600, 300, 10)];
    const hidden = new Map<string, StationLabelLayout>();
    const zoomedOut = stationLabelLayouts(candidates, {
      ...options,
      previousLayouts: hidden,
      zoomDirection: "out",
    });
    expect(zoomedOut.size).toBe(0);
    expect([
      ...stationLabelLayouts(candidates, {
        ...options,
        previousLayouts: zoomedOut,
        zoomDirection: "in",
      }),
    ]).toEqual([
      ["buoy", "full"],
      ["wind", "compact"],
    ]);
  });

  it("allows selecting a hidden wind chip during zoom-out", () => {
    const candidate = station("selected", 300, 300);
    expect([
      ...stationLabelLayouts([candidate], {
        selectedId: candidate.id,
        previousLayouts: new Map(),
        zoomDirection: "out",
      }),
    ]).toEqual([[candidate.id, "compact"]]);
  });

  it("can initialize chips during zoom-out before any layout history exists", () => {
    expect([
      ...stationLabelLayouts([station("wind", 300, 300)], {
        ...options,
        zoomDirection: "out",
      }),
    ]).toEqual([["wind", "compact"]]);
  });

  it("keeps buoy wind while neighboring wave chips emerge during a slow zoom-in", () => {
    let previousLayouts = stationLabelLayouts(
      [buoy("preferred", 300, 300, 0), buoy("nearby", 350, 300, 1)],
      options
    );
    expect([...previousLayouts]).toEqual([["preferred", "full"]]);
    const nearbyLayouts: Array<StationLabelLayout | undefined> = [];
    for (let x = 355; x <= 500; x += 5) {
      const candidates = [buoy("preferred", 300, 300, 0), buoy("nearby", x, 300, 1)];
      const next = stationLabelLayouts(candidates, {
        ...options,
        previousLayouts,
        zoomDirection: "in",
      });
      expect(next.get("preferred")).toBe("full");
      expect(
        stationLabelLayouts([...candidates].reverse(), {
          ...options,
          previousLayouts,
          zoomDirection: "in",
        })
      ).toEqual(next);
      nearbyLayouts.push(next.get("nearby"));
      previousLayouts = next;
    }
    // The neighbor first fits as waves, then gains wind once, without going back.
    expect(nearbyLayouts).toContain(undefined);
    expect(nearbyLayouts).toContain("compact");
    const firstFull = nearbyLayouts.indexOf("full");
    expect(firstFull).toBeGreaterThan(0);
    expect(nearbyLayouts.slice(firstFull).every((layout) => layout === "full")).toBe(true);
  });

  it("keeps St Paul visible as Ingonish and Sydney become eligible during zoom-in", () => {
    const wind = (id: string, x: number, y: number) =>
      station(id, x, y, stationLabelPriority({ id, kind: "wind", stale: false }));
    const stPaul = wind("environment_canada:CWEF", 400, 300);
    const initial = [
      buoy("buoy", 300, 300),
      wind("environment_canada:CXIB", 300, 300),
      wind("environment_canada:CYQY", 300, 300),
      stPaul,
    ];
    let previousLayouts = stationLabelLayouts(initial, options);
    expect(previousLayouts.has(stPaul.id)).toBe(true);
    for (const [ingonishX, sydneyX] of [
      [420, 300],
      [420, 425],
      [430, 420],
      [800, 600],
    ]) {
      const candidates = [
        buoy("buoy", 300, 300),
        wind("environment_canada:CXIB", ingonishX, 300),
        wind("environment_canada:CYQY", sydneyX, 300),
        stPaul,
      ];
      const next = stationLabelLayouts(candidates, {
        ...options,
        previousLayouts,
        zoomDirection: "in",
      });
      expect(next.has(stPaul.id)).toBe(true);
      expect(
        stationLabelLayouts([...candidates].reverse(), {
          ...options,
          previousLayouts,
          zoomDirection: "in",
        })
      ).toEqual(next);
      previousLayouts = next;
    }
    expect(previousLayouts.has("environment_canada:CXIB")).toBe(true);
    expect(previousLayouts.has("environment_canada:CYQY")).toBe(true);
  });

  it("still prefers buoy waves over an established wind chip", () => {
    const candidates = [buoy("buoy", 300, 300), station("wind", 300, 300, 10)];
    expect([
      ...stationLabelLayouts(candidates, {
        ...options,
        previousLayouts: new Map([["wind", "compact"]]),
        zoomDirection: "in",
      }),
    ]).toEqual([["buoy", "full"]]);
  });

  it.each(["out", "none"] as const)(
    "allows neighboring buoy waves to reclaim wind space during %s movement",
    (zoomDirection) => {
      const previousLayouts = new Map<string, StationLabelLayout>([
        ["preferred", "full"],
        ["nearby", "compact"],
      ]);
      expect([
        ...stationLabelLayouts([buoy("preferred", 300, 300, 0), buoy("nearby", 400, 300, 1)], {
          ...options,
          previousLayouts,
          zoomDirection,
        }),
      ]).toEqual([
        ["preferred", "compact"],
        ["nearby", "compact"],
      ]);
    }
  );

  it("keeps expanded buoys stable through small changes in measured height", () => {
    let previousLayouts = new Map<string, StationLabelLayout>([["buoy", "full"]]);
    const nearby = { ...station("waves", 349, 322, 1), kind: "buoy" as const };
    nearby.label.top = 310.5;
    nearby.label.bottom = 333.5;
    for (const height of [21, 23, 21, 23, 21, 23]) {
      const candidate = buoy("buoy", 300, 300);
      for (const rect of [candidate.label, candidate.fullLabel!]) {
        rect.top = 300 - height / 2;
        rect.bottom = 300 + height / 2;
      }
      const layouts = stationLabelLayouts([candidate, nearby], { ...options, previousLayouts });
      expect(layouts.get("buoy")).toBe("full");
      previousLayouts = layouts;
    }
  });

  it("switches once when crowded and waits for clear space before expanding again", () => {
    let previousLayouts = stationLabelLayouts(
      [buoy("buoy", 300, 300), { ...station("waves", 460, 300, 1), kind: "buoy" }],
      options
    );
    const sequence: string[] = [];
    for (const x of [449, 448, 449, 448, 446, 448, 449, 448, 449, 460]) {
      previousLayouts = stationLabelLayouts(
        [buoy("buoy", 300, 300), { ...station("waves", x, 300, 1), kind: "buoy" }],
        { ...options, previousLayouts }
      );
      sequence.push(previousLayouts.get("buoy")!);
    }
    expect(sequence).toEqual([
      "full",
      "full",
      "full",
      "full",
      "compact",
      "compact",
      "compact",
      "compact",
      "compact",
      "full",
    ]);
  });

  it("uses the same overlap budget for wave-only and full buoy neighbors", () => {
    const candidates = [buoy("established", 300, 300, 0), buoy("neighbor", 350, 325.2, 1)];
    let previousLayouts = new Map<string, StationLabelLayout>([
      ["established", "full"],
      ["neighbor", "compact"],
    ]);
    for (const zoomDirection of ["in", "none", "in", "none"] as const) {
      previousLayouts = stationLabelLayouts(candidates, {
        ...options,
        previousLayouts,
        zoomDirection,
      });
      expect([...previousLayouts]).toEqual([
        ["established", "full"],
        ["neighbor", "compact"],
      ]);
    }
  });

  it("expands buoys in priority order without overlapping their full chips", () => {
    const candidates = [buoy("preferred", 300, 300, 0), buoy("other", 460, 300, 1)];
    const expected = [
      ["preferred", "full"],
      ["other", "compact"],
    ];
    expect([...stationLabelLayouts(candidates, options)]).toEqual(expected);
    expect([...stationLabelLayouts([...candidates].reverse(), options)]).toEqual(expected);
  });

  it("allows the full buoy chip to extend past the viewport edge", () => {
    expect([...stationLabelLayouts([buoy("buoy", 20, 300)], options)]).toEqual([["buoy", "full"]]);
  });

  it("keeps the preferred chip when neighboring fallback dots sit beneath it", () => {
    const candidates = [station("wind", 300, 300, 10), station("buoy", 330, 300, 0)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["buoy"]);
  });

  it("shows centered chips with enough space between them", () => {
    const candidates = [
      {
        id: "a",
        kind: "wind" as const,
        priority: 1,
        label: { left: 270, right: 330, top: 288, bottom: 312 },
      },
      {
        id: "b",
        kind: "wind" as const,
        priority: 1,
        label: { left: 270, right: 330, top: 258, bottom: 282 },
      },
    ];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["a", "b"]);
  });

  it("still suppresses heavily overlapping compact chips", () => {
    const candidates = [
      {
        id: "a",
        kind: "wind" as const,
        priority: 1,
        label: { left: 270, right: 330, top: 288, bottom: 312 },
      },
      {
        id: "b",
        kind: "wind" as const,
        priority: 1,
        label: { left: 280, right: 340, top: 288, bottom: 312 },
      },
    ];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["a"]);
    expect([...visibleStationLabels(candidates, { ...options, selectedId: "b" })]).toEqual(["b"]);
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

  it("protects a selected buoy's dot below its raised chip", () => {
    const selected = station("selected", 300, 300);
    selected.label = { left: 240, right: 360, top: 240, bottom: 268 };
    expect([
      ...visibleStationLabels([selected, station("nearby", 340, 300)], {
        ...options,
        selectedId: "selected",
      }),
    ]).toEqual(["selected"]);
  });

  it("allows a little overlap", () => {
    expect([
      ...visibleStationLabels([station("a", 300, 300), station("b", 410, 300)], options),
    ]).toEqual(["a", "b"]);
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

  it("keeps offscreen chip layouts ready before panning them into view", () => {
    const candidates = [station("clipped", -20, 300), station("offscreen", -300, 500)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["clipped", "offscreen"]);
  });

  it("preserves chip, dot and buoy wind layouts while panning at a fixed zoom", () => {
    const candidates = [
      buoy("buoy", 300, 300),
      station("crowded", 330, 300, 10),
      station("separate", 800, 600, 11),
    ];
    const expected = stationLabelLayouts(candidates, options);
    expect([...expected]).toEqual([
      ["buoy", "full"],
      ["separate", "compact"],
    ]);
    let previousLayouts = expected;
    for (const [x, y] of [
      [-2000, 0],
      [0, -1000],
      [2000, 0],
      [0, 2000],
      [25, -10],
      [0, 0],
    ]) {
      const translate = (rect: StationLabelCandidate["label"]) => ({
        left: rect.left + x,
        right: rect.right + x,
        top: rect.top + y,
        bottom: rect.bottom + y,
      });
      previousLayouts = stationLabelLayouts(
        candidates.map((candidate) => ({
          ...candidate,
          label: translate(candidate.label),
          fullLabel: candidate.fullLabel && translate(candidate.fullLabel),
          position: candidate.position && translate(candidate.position),
        })),
        { ...options, previousLayouts }
      );
      expect(previousLayouts).toEqual(expected);
    }
  });

  it("uses stable priority regardless of input order", () => {
    const candidates = [station("wind", 300, 300, 1), station("buoy", 400, 300, 0)];
    expect([...visibleStationLabels(candidates, options)]).toEqual(["buoy"]);
    expect([...visibleStationLabels([...candidates].reverse(), options)]).toEqual(["buoy"]);
  });
});

describe("stationLabelPriority", () => {
  const wind = (id: string) => stationLabelPriority({ id, kind: "wind", stale: false });

  it("prefers even a stale buoy over a fresh regional wind station", () => {
    const buoy = stationLabelPriority({
      id: "environment_canada:44258",
      kind: "buoy",
      stale: true,
    });
    expect(buoy).toBeLessThan(wind("environment_canada:CAHK"));
  });

  it.each([
    ["environment_canada:CYQI", "environment_canada:CWVU"], // Yarmouth over Brier Island
    ["environment_canada:CWWE", "environment_canada:CACP"], // Western Head over Baccaro
    ["environment_canada:CAHK", "environment_canada:CAOS"], // Halifax over Osborne Head
    ["environment_canada:CYQY", "environment_canada:CWEF"], // Sydney over St Paul Island
  ])("keeps %s ahead of %s when their chips collide", (preferredId, nearbyId) => {
    const candidates = [
      station(nearbyId, 300, 300, wind(nearbyId)),
      station(preferredId, 330, 300, wind(preferredId)),
    ];
    expect([...visibleStationLabels(candidates, options)]).toEqual([preferredId]);
    expect([...visibleStationLabels([...candidates].reverse(), options)]).toEqual([preferredId]);
  });

  it("prefers fresh readings within the same buoy or wind priority", () => {
    for (const kind of ["buoy", "wind"] as const) {
      const value = { id: "example", kind };
      expect(stationLabelPriority({ ...value, stale: false })).toBeLessThan(
        stationLabelPriority({ ...value, stale: true })
      );
    }
  });
});
