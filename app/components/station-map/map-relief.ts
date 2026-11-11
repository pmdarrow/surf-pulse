import type { Map } from "maplibre-gl";

export const BATHYMETRY_SOURCE = "bathymetry";
export const LAND_COVER_SOURCE = "generalized-land-cover";

export function addLandCover(map: Map) {
  // Give the wide view some texture until Bright's detailed land cover takes over.
  // Keep Bright's water fill above this layer so it still defines the coastline.
  const beforeLandCover = "landcover-glacier";
  if (!map.getLayer(beforeLandCover)) return;
  map.addSource(LAND_COVER_SOURCE, {
    type: "vector",
    tiles: ["https://tiles.versatiles.org/tiles/landcover-vector/{z}/{x}/{y}"],
    maxzoom: 6,
    attribution:
      '<a href="https://docs.versatiles.org/compendium/specification_shortbread_landcover.html">VersaTiles</a> · <a href="https://esa-worldcover.org/en/data-access">© ESA WorldCover project 2021</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
  });
  map.addLayer(
    {
      id: LAND_COVER_SOURCE,
      type: "fill",
      source: LAND_COVER_SOURCE,
      "source-layer": "landcover",
      maxzoom: 9,
      filter: ["in", ["get", "kind"], ["literal", ["forest", "grassland", "heath", "scrub"]]],
      paint: {
        "fill-antialias": false,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 1, 9, 0],
        // Use Bright's woodland and grass colors, softened for the larger areas.
        "fill-color": [
          "match",
          ["get", "kind"],
          "forest",
          "rgba(102, 170, 68, 0.18)",
          "rgba(216, 232, 200, 0.55)",
        ],
      },
    },
    beforeLandCover
  );
}

export function addBathymetry(map: Map) {
  // Insert above OpenFreeMap's main water fill, beneath roads and labels.
  const beforeLayer = "water-intermittent";
  if (!map.getLayer(beforeLayer)) return;

  map.addSource(BATHYMETRY_SOURCE, {
    type: "raster-dem",
    encoding: "terrarium",
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    tileSize: 256,
    maxzoom: 9,
    attribution:
      '<a href="https://registry.opendata.aws/terrain-tiles/">Bathymetry: NOAA ETOPO1 / Mapzen</a>',
  });
  map.addLayer(
    {
      id: BATHYMETRY_SOURCE,
      type: "color-relief",
      source: BATHYMETRY_SOURCE,
      maxzoom: 11,
      paint: {
        "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], 9, 1, 11, 0],
        // Match the basemap water near shore to soften differences in coastline resolution.
        "color-relief-color": [
          "interpolate",
          ["linear"],
          ["elevation"],
          -6000,
          "#729dbd",
          -4000,
          "#7da8c5",
          -1800,
          "#8ab3ce",
          -500,
          "#9bbfd5",
          -160,
          "#a8cade",
          -45,
          "#aecfe2",
          -12,
          "rgba(174, 207, 226, 0)",
        ],
      },
    },
    beforeLayer
  );
}
