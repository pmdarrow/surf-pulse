import {
  type RouteConfig,
  type RouteConfigEntry,
  index,
  layout,
  route,
} from "@react-router/dev/routes";

/**
 * Prototype routes live in the gitignored `app/lab` folder. The glob matches
 * nothing when the folder is absent, and lab routes are skipped in production.
 */
const labModules = import.meta.glob<{ default: RouteConfigEntry[] }>("./lab/routes.ts", {
  eager: true,
});
const isProduction =
  import.meta.env.PROD ||
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV ===
    "production";
const labRoutes = isProduction ? [] : Object.values(labModules).flatMap((m) => m.default);

export default [
  layout("routes/app-layout.tsx", [
    index("routes/favourites.tsx"),
    route("stations/:source/:stationId", "routes/station.tsx"),
    // The station opened on the map is part of the address so that it can be bookmarked.
    route("map/:source?/:stationId?", "routes/map.tsx"),
  ]),
  route("api/history/:source/:stationId", "routes/station-history.ts"),
  ...labRoutes,
] satisfies RouteConfig;
