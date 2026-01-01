/**
 * Surf-Pulse Jobs Worker
 *
 * Dedicated Cloudflare Worker for running scheduled cron jobs and scraper tasks.
 * Separated from the main app worker for better separation of concerns.
 */

import { drizzle } from "drizzle-orm/d1";
import { scrapeObservations } from "@/jobs/scrape-observations";
import { scrapeStations } from "@/jobs/scrape-stations";

interface JobsEnv {
  DB: D1Database;
}

export default {
  /**
   * HTTP handler for manual job triggers.
   * Consolidated here for separate analytics tracking in Cloudflare dashboard.
   */
  async fetch(request: Request, env: JobsEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const db = drizzle(env.DB);

    try {
      if (path === "/api/scrape-observations") {
        console.log("[jobs] Manual trigger: scrape-observations");
        const result = await scrapeObservations(db);
        return Response.json({ success: true, ...result });
      }

      if (path === "/api/scrape-stations") {
        console.log("[jobs] Manual trigger: scrape-stations");
        const result = await scrapeStations(db);
        return Response.json({ success: true, ...result });
      }

      return Response.json({ error: "Not found" }, { status: 404 });
    } catch (error) {
      console.error("[jobs] Error:", error);
      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      return Response.json({ success: false, error: message, stack }, { status: 500 });
    }
  },

  /**
   * Scheduled event handler - triggered by cron schedules defined in wrangler.jobs.jsonc
   */
  async scheduled(controller: ScheduledController, env: JobsEnv): Promise<void> {
    const db = drizzle(env.DB);

    console.log(`[jobs] Cron triggered: ${controller.cron}`);

    // Currently only observations scrape runs on cron
    const result = await scrapeObservations(db);
    console.log(
      `[jobs] Scraped ${result.scraped} observations from: ${result.stationIds.join(", ")}`
    );
  },
} satisfies ExportedHandler<JobsEnv>;
