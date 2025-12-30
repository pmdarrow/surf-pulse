import { drizzle } from "drizzle-orm/d1";
import { scrapeObservations } from "@/jobs/scrape-observations";
import type { Route } from "./+types/api.scrape-observations";

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const result = await scrapeObservations(db);

  return Response.json({
    success: true,
    ...result,
  });
}
