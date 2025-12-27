import { drizzle } from "drizzle-orm/d1";
import { stations, type Station } from "../../db/schema";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Surf Pulse" },
    {
      name: "description",
      content: "Surf conditions tracker - aggregates wave and wind data for surf decisions",
    },
  ];
}

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const allStations = await db.select().from(stations);

  return { stations: allStations };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-8">
      <h1 className="text-4xl font-bold">Surf Pulse</h1>

      <div className="w-full max-w-md">
        <h2 className="mb-4 text-xl font-semibold">Stations</h2>
        <ul className="space-y-2">
          {loaderData.stations.map((station: Station) => (
            <li
              key={station.id}
              className="rounded-lg border border-gray-200 p-4 dark:border-gray-700"
            >
              <div className="flex items-center gap-2">
                <span className="text-lg">{station.type === "buoy" ? "🚢" : "🏠"}</span>
                <p className="font-medium">{station.name}</p>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400">{station.location}</p>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
