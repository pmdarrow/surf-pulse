import {
  WAVE_HEIGHT_STOPS,
  WIND_STOPS,
  contrastRatio,
  fmtHeight,
  fmtPeriod,
  fmtWind,
  periodColor,
  readingInk,
  screenTo,
  waveAppearance,
  windAppearance,
  windColor,
} from "../scales";

const KT = 1 / 0.539957; // 1 knot in km/h

describe("windColor", () => {
  it("is grey when missing", () => {
    expect(windColor(null)).toBe("#cbd5e1");
  });

  it("steps through the scale by knots", () => {
    expect(windColor(2 * KT)).toBe("#94a3b8");
    expect(windColor(12 * KT)).toBe("#10b981");
    expect(windColor(22 * KT)).toBe("#f97316");
    expect(windColor(40 * KT)).toBe("#a21caf");
  });
});

describe("periodColor", () => {
  it("steps through the scale by seconds", () => {
    expect(periodColor(null)).toBe("#cbd5e1");
    expect(periodColor(4)).toBe("#94a3b8");
    expect(periodColor(11)).toBe("#0ea5e9");
    expect(periodColor(16)).toBe("#7e22ce");
  });
});

describe("pill appearance", () => {
  const appearance = (heightM: number | null, periodS: number | null) =>
    waveAppearance({ heightM, periodS, dirDeg: null });

  it("colours waves blue whatever their size or period", () => {
    expect(appearance(0.5, 6).tint).toBe("var(--wave-fill)");
    expect(appearance(4, 14)).toEqual(appearance(0.5, null));
  });

  it("colours wind lavender whatever its speed", () => {
    expect(windAppearance(5).tint).toBe("var(--wind-fill)");
    expect(windAppearance(80)).toEqual(windAppearance(5));
  });
});

describe("reading ink", () => {
  // The chip tint: the reading colour mixed 30% into the white card (sRGB).
  const tintOf = (hex: string) =>
    "#" +
    [1, 3, 5]
      .map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.3 + 255 * 0.7))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");

  it.each([...WIND_STOPS, ...WAVE_HEIGHT_STOPS].map(([, color]) => color))(
    "%s ink reads at AA on its own tint",
    (color) => {
      expect(contrastRatio(readingInk(color), tintOf(color))).toBeGreaterThanOrEqual(4.5);
    }
  );

  it("keeps the hue family but darkens bright colours", () => {
    const ink = readingInk("#eab308"); // yellow-500
    expect(ink).not.toBe("#eab308");
    expect(contrastRatio(ink, "#ffffff")).toBeGreaterThan(contrastRatio("#eab308", "#ffffff"));
  });

  it("uses ink against the plain card when a reading is missing", () => {
    expect(contrastRatio(windAppearance(null).ink, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    const wave = waveAppearance({ heightM: NaN, periodS: 8, dirDeg: null });
    expect(wave.tint).toBe("var(--card)");
    expect(contrastRatio(wave.ink, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("screenTo", () => {
  it("flips a from-bearing to the travel direction", () => {
    expect(screenTo(225)).toBe(45);
    expect(screenTo(0)).toBe(180);
  });

  it("compensates for map rotation", () => {
    expect(screenTo(225, 90)).toBe(315);
    expect(screenTo(90, -90)).toBe(0);
  });
});

describe("formatting", () => {
  const units = { windSpeed: "knots", waveHeight: "feet" } as const;

  it("rounds wind and handles missing values", () => {
    expect(fmtWind(14.4 * KT, units)).toBe("14");
    expect(fmtWind(null, units)).toBe("—");
  });

  it("shows one decimal for small waves, whole feet for big ones", () => {
    expect(fmtHeight(1, units)).toBe("3.3");
    expect(fmtHeight(4, units)).toBe("13");
    expect(fmtHeight(1, { ...units, waveHeight: "meters" })).toBe("1.0");
  });

  it("formats period", () => {
    expect(fmtPeriod(11.4)).toBe("11s");
    expect(fmtPeriod(null)).toBe("—");
  });
});
