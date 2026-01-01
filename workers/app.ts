import { createRequestHandler } from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { scrapeObservations } from "../app/jobs/scrape-observations";

// Extend React Router's AppLoadContext to include Cloudflare-specific bindings
declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      // Cloudflare Workers environment bindings (KV, D1, R2, etc.)
      env: Env;
      // Execution context for waitUntil() and passThroughOnException()
      ctx: ExecutionContext;
      // User's inferred timezone from Cloudflare (e.g., "America/New_York")
      timezone: string;
    };
  }
}

// Initialize React Router to handle requests using the compiled app bundle
const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE
);

// Cloudflare Workers entry point
export default {
  async fetch(request, env, ctx) {
    // Pass Cloudflare bindings to React Router loaders/actions via context
    // request.cf.timezone is inferred from user's IP (undefined in local dev)
    const timezone = (request.cf?.timezone as string) || "UTC";
    return requestHandler(request, {
      cloudflare: { env, ctx, timezone },
    });
  },

  async scheduled(_event, env) {
    const db = drizzle(env.DB);
    const result = await scrapeObservations(db);
    console.log(`Scraped and stored ${result.scraped} observations`);
  },
} satisfies ExportedHandler<Env>;
