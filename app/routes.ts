import { type RouteConfig, type RouteConfigEntry, index, route } from "@react-router/dev/routes";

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
  index("routes/home.tsx"),
  route("map", "routes/map.tsx"),
  route("map/stations/:source/:stationId", "routes/station-history.ts"),
  ...labRoutes,
] satisfies RouteConfig;
