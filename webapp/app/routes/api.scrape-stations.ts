import { drizzle } from "drizzle-orm/d1";
import { scrapeStations } from "@/jobs/scrape-stations";
import type { Route } from "./+types/api.scrape-stations";

export async function loader({ context }: Route.LoaderArgs) {
  console.log("[scrape-stations] Starting station scrape...");
  try {
    const db = drizzle(context.cloudflare.env.DB);
    const result = await scrapeStations(db);
    console.log("[scrape-stations] Completed successfully:", JSON.stringify(result));
    return Response.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("[scrape-stations] Error:", error);
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    return Response.json({ success: false, error: message, stack }, { status: 500 });
  }
}
