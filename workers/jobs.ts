/**
 * Surf-Pulse Jobs Worker
 *
 * Dedicated Cloudflare Worker for running scheduled cron jobs and scraper tasks.
 * Separated from the main app worker for better separation of concerns.
 */

import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { and, desc, eq } from "drizzle-orm";
import { observations } from "@db/schema";
import { scrapeObservations } from "@/jobs/scrape-observations";
import { scrapeStations } from "@/jobs/scrape-stations";
import { detectReportingInterval } from "@/jobs/detect-reporting-interval";
import { detectAvailableFields } from "@/jobs/detect-available-fields";

interface JobsEnv {
  DB: D1Database;
}

const CRON_SCRAPE_OBSERVATIONS = "*/10 * * * *";
const CRON_DETECT_REPORTING_INTERVAL = "17 */12 * * *";

const manualJobs = new Map<string, (db: DrizzleD1Database) => Promise<object>>([
  ["/api/scrape-observations", scrapeObservations],
  ["/api/scrape-stations", scrapeStations],
  ["/api/detect-reporting-interval", detectReportingInterval],
  ["/api/detect-available-fields", detectAvailableFields],
]);

function methodNotAllowed(allowed: "GET" | "POST") {
  return Response.json(
    { error: "Method not allowed" },
    { status: 405, headers: { Allow: allowed } }
  );
}

export default {
  /**
   * HTTP handler for manual job triggers.
   * Consolidated here for separate analytics tracking in Cloudflare dashboard.
   */
  async fetch(request: Request, env: JobsEnv, ctx: ExecutionContext): Promise<Response> {
    // Cloudflare sets this context only after Access authenticates a request.
    if (!ctx.access) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      const job = manualJobs.get(path);
      if (job) {
        if (request.method !== "POST") return methodNotAllowed("POST");

        // A browser might send an Access cookie with a cross-origin form submission.
        const origin = request.headers.get("Origin");
        if (origin !== null && origin !== url.origin) {
          return Response.json({ error: "Forbidden" }, { status: 403 });
        }

        console.log("[jobs] Manual trigger:", path);
        const result = await job(drizzle(env.DB));
        return Response.json({ success: true, ...result });
      }

      // Debug endpoint: /api/debug/station?source=environment_canada&id=44258&limit=10
      // Shows recent observations for a station to help investigate stale data issues
      if (path === "/api/debug/station") {
        if (request.method !== "GET") return methodNotAllowed("GET");
        const source = url.searchParams.get("source");
        const stationId = url.searchParams.get("id");
        const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "10"), 50);

        if (!source || !stationId) {
          return Response.json({ error: "Missing required params: source, id" }, { status: 400 });
        }

        const now = new Date();
        const recentObs = await drizzle(env.DB)
          .select({
            timestamp: observations.timestamp,
            scrapedAt: observations.scrapedAt,
            sigWaveHeightM: observations.sigWaveHeightM,
            windSpeedKmh: observations.windSpeedKmh,
          })
          .from(observations)
          .where(
            and(
              eq(observations.source, source as "environment_canada"),
              eq(observations.stationId, stationId)
            )
          )
          .orderBy(desc(observations.timestamp))
          .limit(limit);

        // Calculate ages and gaps
        const withMetadata = recentObs.map((obs, i) => {
          const obsTime = new Date(obs.timestamp);
          const scrapedTime = new Date(obs.scrapedAt);
          const ageMinutes = Math.round((now.getTime() - obsTime.getTime()) / 1000 / 60);
          const scrapeDelayMinutes = Math.round(
            (scrapedTime.getTime() - obsTime.getTime()) / 1000 / 60
          );

          // Gap to previous observation (if any)
          let gapMinutes: number | null = null;
          if (i < recentObs.length - 1) {
            const prevTime = new Date(recentObs[i + 1].timestamp);
            gapMinutes = Math.round((obsTime.getTime() - prevTime.getTime()) / 1000 / 60);
          }

          return {
            ...obs,
            ageMinutes,
            scrapeDelayMinutes,
            gapMinutes,
          };
        });

        return Response.json({
          station: { source, stationId },
          queriedAt: now.toISOString(),
          observations: withMetadata,
          summary: {
            count: recentObs.length,
            latestTimestamp: recentObs[0]?.timestamp ?? null,
            latestAgeMinutes: withMetadata[0]?.ageMinutes ?? null,
            avgGapMinutes:
              withMetadata.length > 1
                ? Math.round(
                    withMetadata.slice(0, -1).reduce((sum, o) => sum + (o.gapMinutes ?? 0), 0) /
                      (withMetadata.length - 1)
                  )
                : null,
          },
        });
      }

      return Response.json({ error: "Not found" }, { status: 404 });
    } catch (error) {
      console.error("[jobs] Error:", error);
      return Response.json({ success: false, error: "Internal server error" }, { status: 500 });
    }
  },

  /**
   * Scheduled event handler - triggered by cron schedules defined in wrangler.jobs.jsonc
   */
  async scheduled(controller: ScheduledController, env: JobsEnv): Promise<void> {
    const db = drizzle(env.DB);

    console.log(`[jobs] Cron triggered: ${controller.cron} at ${new Date().toISOString()}`);

    if (controller.cron === CRON_SCRAPE_OBSERVATIONS) {
      const result = await scrapeObservations(db);

      console.log(
        `[jobs] Scrape complete: ${result.scraped} fetched, ${result.stored} stored, ${result.duplicates} duplicates`
      );

      if (result.stationIds.length > 0) {
        console.log(`[jobs] Successful stations: ${result.stationIds.join(", ")}`);
      }

      if (result.failed.length > 0) {
        console.warn(`[jobs] Failed stations: ${result.failed.join(", ")}`);
      }

      if (result.skippedNoTimestamp.length > 0) {
        console.warn(`[jobs] Skipped (no timestamp): ${result.skippedNoTimestamp.join(", ")}`);
      }

      return;
    }

    if (controller.cron === CRON_DETECT_REPORTING_INTERVAL) {
      const result = await detectReportingInterval(db);

      console.log(
        `[jobs] Reporting interval detection complete: ${result.updated} updated, ${result.skipped} skipped`
      );

      return;
    }

    console.warn(`[jobs] Unknown cron schedule: ${controller.cron}`);
  },
} satisfies ExportedHandler<JobsEnv>;
