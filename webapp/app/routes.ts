import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("api/scrape-stations", "routes/api.scrape-stations.ts"),
  route("api/scrape-observations", "routes/api.scrape-observations.ts"),
] satisfies RouteConfig;
