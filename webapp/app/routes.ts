import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("api/scrape", "routes/api.scrape.ts"),
] satisfies RouteConfig;
