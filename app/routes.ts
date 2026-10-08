import { type RouteConfig, type RouteConfigEntry, index, route } from "@react-router/dev/routes";

/**
 * Prototype routes live in the gitignored `app/lab` folder. Load them when the
 * folder exists locally; never include them in production builds.
 */
async function labRoutes(): Promise<RouteConfigEntry[]> {
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined>; argv?: string[] } }
  ).process;
  if (proc?.env?.NODE_ENV === "production" || proc?.argv?.includes("build")) return [];
  // Non-literal specifier so type-checking doesn't require the folder to exist.
  const labRouteConfig = "./lab/routes.ts";
  try {
    return (await import(/* @vite-ignore */ labRouteConfig)).default as RouteConfigEntry[];
  } catch {
    return [];
  }
}

export default (async () => [
  index("routes/home.tsx"),
  route("map", "routes/map.tsx"),
  ...(await labRoutes()),
])() satisfies RouteConfig;
