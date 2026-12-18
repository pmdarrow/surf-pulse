import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  layout("routes/app-layout.tsx", [
    index("routes/favourites.tsx"),
    route("data-sources", "routes/data-sources.tsx"),
    route("stations/:source/:stationId", "routes/station.tsx"),
    // The station opened on the map is part of the address so that it can be bookmarked.
    route("map/:source?/:stationId?", "routes/map.tsx"),
  ]),
  route("api/history/:source/:stationId", "routes/station-history.ts"),
] satisfies RouteConfig;
