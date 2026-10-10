import {
  fmtHeight,
  fmtPeriod,
  fmtWind,
  screenTo,
  waveHeightColor,
  waveHeightTint,
  windColor,
  windTint,
} from "../scales";

const KT = 1 / 0.539957; // 1 knot in km/h

describe("windColor", () => {
  it("is grey when missing", () => {
    expect(windColor(null)).toBe("#cbd5e1");
    expect(windColor(NaN)).toBe("#cbd5e1");
  });

  it("matches the Tint example's bands in knots", () => {
    expect(windColor(0)).toBe("#94a3b8");
    expect(windColor(5 * KT)).toBe("#38bdf8");
    expect(windColor(10 * KT)).toBe("#10b981");
    expect(windColor(15 * KT)).toBe("#eab308");
    expect(windColor(20 * KT)).toBe("#f97316");
    expect(windColor(27 * KT)).toBe("#ef4444");
    expect(windColor(34 * KT)).toBe("#a21caf");
  });

  it("keeps intermediate speeds within their band", () => {
    expect(windColor(4.9 * KT)).toBe("#94a3b8");
    expect(windColor(7.5 * KT)).toBe("#38bdf8");
    expect(windColor(17.5 * KT)).toBe("#eab308");
    expect(windColor(26.9 * KT)).toBe("#f97316");
  });

  it("clamps speeds outside the reference scale", () => {
    expect(windColor(-2 * KT)).toBe("#94a3b8");
    expect(windColor(60 * KT)).toBe("#a21caf");
  });
});

describe("waveHeightColor", () => {
  it("keeps Tint's palette and maps the bands to height in metres", () => {
    expect(waveHeightColor(null)).toBe("#cbd5e1");
    expect(waveHeightColor(NaN)).toBe("#cbd5e1");
    expect(waveHeightColor(0)).toBe("#94a3b8");
    expect(waveHeightColor(0.5)).toBe("#5eead4");
    expect(waveHeightColor(1)).toBe("#14b8a6");
    expect(waveHeightColor(1.5)).toBe("#0ea5e9");
    expect(waveHeightColor(2)).toBe("#4f46e5");
    expect(waveHeightColor(3)).toBe("#7e22ce");
  });

  it("keeps heights within their bands and clamps outside the scale", () => {
    expect(waveHeightColor(-1)).toBe("#94a3b8");
    expect(waveHeightColor(0.49)).toBe("#94a3b8");
    expect(waveHeightColor(0.9)).toBe("#5eead4");
    expect(waveHeightColor(2.5)).toBe("#4f46e5");
    expect(waveHeightColor(10)).toBe("#7e22ce");
  });
});

describe("reading tints", () => {
  it("uses the card background when a reading is missing", () => {
    expect(waveHeightTint(null)).toBe("var(--card)");
    expect(waveHeightTint(NaN)).toBe("var(--card)");
    expect(windTint(null)).toBe("var(--card)");
    expect(windTint(NaN)).toBe("var(--card)");
  });

  it("uses the wind band colour at the Tint example's strength", () => {
    expect(windTint(22 * KT)).toBe("color-mix(in srgb, #f97316 16%, var(--card))");
    expect(windTint(36 * KT)).toBe("color-mix(in srgb, #a21caf 16%, var(--card))");
  });

  it("uses the same height colour for the wave background", () => {
    expect(waveHeightTint(0.9)).toBe("color-mix(in srgb, #5eead4 16%, var(--card))");
    expect(waveHeightTint(2.5)).toBe("color-mix(in srgb, #4f46e5 16%, var(--card))");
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
