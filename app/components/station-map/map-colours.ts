import type { AllPaintProperties, Map } from "maplibre-gl";

import { BATHYMETRY_SOURCE, LAND_COVER_SOURCE } from "./map-relief";

/**
 * Recolours the basemap from the --map-* variables in app/app.css. A colour left unset keeps the
 * basemap's own.
 */

const KEYS = [
  "land",
  "water",
  "water-deep",
  "river",
  "green",
  "wood",
  "sand",
  "road",
  "road-casing",
  "boundary",
  "label",
  "water-label",
  "label-halo",
  "label-minor",
  "road-minor",
  "building",
] as const;
type Key = (typeof KEYS)[number];
type Palette = Partial<Record<Key, string>>;

/** `prop` overrides the layer type's usual colour property. */
type Rule = { match: (id: string, type: string) => boolean; key: Key; prop?: string };

/** The colour property for each kind of layer this recolours. */
const COLOR_PROP: Record<string, string> = {
  background: "background-color",
  fill: "fill-color",
  line: "line-color",
  symbol: "text-color",
};

const MAJOR_ROAD = /^(highway|bridge|tunnel)-(motorway|trunk|primary|secondary|link)/;

const RULES: Rule[] = [
  { match: (id) => id === "background", key: "land" },
  { match: (id) => id === "road_pier", key: "land" },
  {
    match: (id) => id === "water" || id === "water-intermittent",
    key: "water",
  },
  { match: (id, t) => id.startsWith("waterway") && t === "line", key: "river" },
  {
    match: (id) => ["park", "landcover-grass", "landcover-grass-park"].includes(id),
    key: "green",
  },
  { match: (id) => id === "landcover-wood", key: "wood" },
  { match: (id) => id === "landcover-sand", key: "sand" },
  {
    match: (id, t) => t === "line" && MAJOR_ROAD.test(id) && !id.endsWith("-casing"),
    key: "road",
  },
  {
    match: (id, t) => t === "line" && MAJOR_ROAD.test(id) && id.endsWith("-casing"),
    key: "road-casing",
  },
  { match: (id) => id.startsWith("boundary"), key: "boundary" },
  { match: (id) => id.startsWith("label_"), key: "label" },
  { match: (id) => id.startsWith("water_name"), key: "water-label" },
  {
    match: (id) => /^(highway-name|poi|airport|waterway_line_label)/.test(id),
    key: "label-minor",
  },
  { match: (_, t) => t === "symbol", key: "label-halo", prop: "text-halo-color" },
  {
    match: (id, t) =>
      t === "line" &&
      /^(highway|bridge|tunnel)-(minor|service-track)$|^(highway|bridge|tunnel)-path$/.test(id),
    key: "road-minor",
  },
  { match: (id) => id === "building" || id === "building-top", key: "building" },
];

function readPalette(): Palette {
  const styles = getComputedStyle(document.documentElement);
  const palette: Palette = {};
  for (const key of KEYS) {
    const value = styles.getPropertyValue(`--map-${key}`).trim();
    if (value) palette[key] = value;
  }
  return palette;
}

function hexToRgb(hex: string): [number, number, number] {
  const digits = hex.replace("#", "");
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function mix(a: string, b: string, t: number): string {
  const [ra, ga, ba] = hexToRgb(a);
  const [rb, gb, bb] = hexToRgb(b);
  const channel = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${channel(ra, rb)}, ${channel(ga, gb)}, ${channel(ba, bb)})`;
}

function rgba(hex: string, alpha: number): string {
  return `rgba(${hexToRgb(hex).join(", ")}, ${alpha})`;
}

/** Depth bands from the open ocean (t = 1) up to the shoreline water colour (t = 0). */
const DEPTHS: [number, number][] = [
  [-6000, 1],
  [-4000, 0.8],
  [-1800, 0.6],
  [-500, 0.35],
  [-160, 0.12],
  [-45, 0],
];

function bathymetryRamp(water: string, deep: string) {
  return [
    "interpolate",
    ["linear"],
    ["elevation"],
    ...DEPTHS.flatMap(([depth, t]) => [depth, mix(water, deep, t)]),
    -12,
    rgba(water, 0),
  ];
}

export function applyMapColours(map: Map) {
  const style = map.getStyle();
  if (!style) return;
  const palette = readPalette();
  // Layer names and properties come from the basemap style at run time, so they are plain strings.
  const set = (layer: string, prop: string, value: unknown) =>
    map.setPaintProperty(
      layer,
      prop as keyof AllPaintProperties,
      value as AllPaintProperties[keyof AllPaintProperties]
    );

  for (const layer of style.layers) {
    for (const rule of RULES) {
      const prop = rule.prop ?? COLOR_PROP[layer.type];
      const colour = palette[rule.key];
      if (prop && colour && rule.match(layer.id, layer.type)) {
        set(layer.id, prop, colour);
      }
    }
  }

  if (map.getLayer(BATHYMETRY_SOURCE) && palette.water && palette["water-deep"]) {
    set(
      BATHYMETRY_SOURCE,
      "color-relief-color",
      bathymetryRamp(palette.water, palette["water-deep"])
    );
  }
  if (map.getLayer(LAND_COVER_SOURCE) && palette.wood && palette.green) {
    set(LAND_COVER_SOURCE, "fill-color", [
      "match",
      ["get", "kind"],
      "forest",
      rgba(palette.wood, 0.18),
      rgba(palette.green, 0.55),
    ]);
  }
}
