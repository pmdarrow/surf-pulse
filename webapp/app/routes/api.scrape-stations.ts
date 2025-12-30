import { drizzle } from "drizzle-orm/d1";
import { scrapeStations } from "@/jobs/scrape-stations";
import type { Route } from "./+types/api.scrape-stations";

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const result = await scrapeStations(db);

  return Response.json({
    success: true,
    ...result,
  });
}
