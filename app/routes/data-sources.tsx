import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { observations } from "@db/schema";
import { CANDHIS_STATION } from "@scrapers/candhis";
import { NERACOOS_BUOYS } from "@scrapers/neracoos";
import { Brand, PageHeader } from "@/components/AppChrome";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { TRACKED_STATIONS, type Source } from "@/lib/stations";
import { timeZoneFromCookie } from "@/lib/view-date";
import type { Route } from "./+types/data-sources";

export function meta() {
  return [{ title: "Data sources & licences · Surf Pulse" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  // Read one row using the station and timestamp index. The latest reading and
  // when we downloaded it are separate dates, especially for archived data.
  const db = drizzle(context.get(cloudflareContext).env.DB);
  const [latest] = await db
    .select({ observed: observations.timestamp, fetched: observations.scrapedAt })
    .from(observations)
    .where(
      and(
        eq(observations.source, CANDHIS_STATION.source),
        eq(observations.stationId, CANDHIS_STATION.stationId)
      )
    )
    .orderBy(desc(observations.timestamp))
    .limit(1)
    // Keep all of the attribution available even if readings are temporarily unavailable.
    .catch(() => []);

  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZoneFromCookie(request.headers.get("Cookie")),
    dateStyle: "medium",
  });
  return {
    candhis: latest
      ? {
          observed: date.format(new Date(latest.observed)),
          fetched: date.format(new Date(latest.fetched)),
        }
      : null,
  };
}

function Provider({
  source,
  name,
  children,
}: {
  source: Source;
  name: string;
  children: ReactNode;
}) {
  return (
    <section
      id={source}
      className="scroll-mt-[calc(4.25rem+env(safe-area-inset-top,0px))] rounded-2xl target:ring-2 target:ring-accent-edge"
    >
      <Card className="gap-2.5 rounded-2xl border-card-edge p-4 text-sm leading-relaxed text-muted-foreground shadow-card sm:p-5 [&_a]:text-accent-foreground [&_a]:underline [&_a]:decoration-primary/60 [&_a]:underline-offset-2 [&_a:hover]:decoration-current">
        <h2 className="text-lg leading-6 font-semibold text-foreground">{name}</h2>
        {children}
      </Card>
    </section>
  );
}

export default function DataSources({
  loaderData: { candhis },
}: Pick<Route.ComponentProps, "loaderData">) {
  const { state } = useLocation();
  const navigate = useNavigate();
  return (
    <main className="text-foreground">
      <div className="sticky top-0 z-30 bg-background">
        <PageHeader
          start={
            <Button
              size="sm"
              onClick={() => {
                // Direct visits from shared links or the API lead to My stations.
                if (state?.fromSurfPulse) void navigate(-1);
                else void navigate("/", { replace: true });
              }}
            >
              <ChevronLeft aria-hidden /> Back
            </Button>
          }
        >
          <Brand date={null} />
        </PageHeader>
      </div>
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:px-6">
        <h1 className="text-2xl leading-8 font-medium">Data sources &amp; licences</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Surf Pulse is independent of these providers. We show readings in your local time, convert
          units and round values for display. Reports can arrive late or change after quality
          checks.
        </p>

        <Provider source="environment_canada" name="Environment and Climate Change Canada">
          <p>
            ECCC publishes{" "}
            <a href="https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_swobdatamart_en/">
              weather and buoy observations
            </a>{" "}
            and{" "}
            <a href="https://api.weather.gc.ca/collections/climate-hourly">
              hourly climate records
            </a>
            . The Department of National Defence (DND) supplies readings from Osborne Head and
            Halifax Kootenay. NAV CANADA supplies readings from Yarmouth and Sydney Airport.
          </p>
          <p>
            <a href="https://api.weather.gc.ca/collections/swob-marine-stations/items?f=json&amp;limit=1000">
              Marine buoys
            </a>{" "}
            · Data provided by ECCC. All rights reserved.
          </p>
          <p>
            Contains information licenced under the{" "}
            <a href="https://eccc-msc.github.io/open-data/licence/readme_en/">
              Data Server End-use Licence of Environment and Climate Change Canada
            </a>
            .
          </p>
          <h3 className="mt-1 font-semibold text-foreground">Buoy archives</h3>
          <p>
            CIOOS Pacific hosts the{" "}
            <a href="https://data.cioospacific.ca/erddap/info/ECCC_MSC_BUOYS/index.html">
              ECCC buoy archive
            </a>
            . For earlier months we use the{" "}
            <a href="https://data.cioospacific.ca/erddap/info/DFO_MEDS_BUOYS/index.html">
              Marine Environmental Data Service archive
            </a>{" "}
            from Fisheries and Oceans Canada (DFO). We omit wave readings flagged as doubtful or
            wrong.
          </p>
          <p>
            Contains information licensed under the{" "}
            <a href="https://open.canada.ca/en/open-government-licence-canada/">
              Open Government Licence – Canada
            </a>
            .
          </p>
        </Provider>

        <Provider source="smart_atlantic" name="SmartAtlantic">
          <p>
            Xeos Technologies provides the wave data for Meagher’s Beach, with contributions from
            the Canadian Coast Guard. The Marine Institute of Memorial University of Newfoundland
            provides the other three datasets.
          </p>
          <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {TRACKED_STATIONS.filter((station) => station.source === "smart_atlantic").map(
              ({ stationId, displayName }) => (
                <li key={stationId}>
                  <a href={`https://www.smartatlantic.ca/erddap/info/${stationId}/index.html`}>
                    {displayName ?? stationId}
                  </a>
                </li>
              )
            )}
          </ul>
          <p>
            We convert magnetic bearings to true north where needed and express wave direction as
            the direction waves come from. We convert wind speeds from metres per second to
            kilometres per hour.
          </p>
          <p>
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> ·{" "}
            <a href="https://www.smartatlantic.ca/terms.html">SmartAtlantic terms</a>
          </p>
        </Provider>

        <Provider source="candhis" name="Candhis">
          <p>
            DTAM 975 and Cerema provide wave observations for{" "}
            <a href={CANDHIS_STATION.webUrl}>Saint-Pierre and Miquelon (97501)</a> through Candhis.
          </p>
          {candhis && (
            <p>
              Latest observation · {candhis.observed}
              <br />
              Last retrieved by Surf Pulse · {candhis.fetched}
            </p>
          )}
          <p>
            <a href="https://www.data.gouv.fr/pages/legal/licences/etalab-2-0">
              Etalab Open Licence 2.0
            </a>{" "}
            ·{" "}
            <a href="https://candhis.cerema.fr/doc/01_Utilisation.fr.pdf">
              Candhis terms (PDF, French)
            </a>
          </p>
        </Provider>

        <Provider source="neracoos" name="University of Maine and NERACOOS">
          <p>
            The University of Maine’s Physical Oceanography Group operates these buoys. The Gulf of
            Maine Research Institute distributes the readings through NERACOOS, part of the U.S.
            Integrated Ocean Observing System.
          </p>
          <ul className="space-y-2">
            {Object.entries(NERACOOS_BUOYS).map(([id, { name }]) => (
              <li key={id}>
                <span className="block font-medium text-foreground">
                  {name} ({id})
                </span>
                <a href={`https://data.neracoos.org/erddap/info/${id}_met/index.html`}>Weather</a> ·{" "}
                <a href={`https://data.neracoos.org/erddap/info/${id}_waves/index.html`}>Waves</a> ·{" "}
                <a href={`https://data.neracoos.org/erddap/info/${id}_ocean_001m/index.html`}>
                  Water temperature
                </a>
              </li>
            ))}
          </ul>
          <p>
            We omit values flagged as suspect, failed or missing. These datasets allow free use and
            redistribution. They carry no warranty and are unsuitable for legal use.{" "}
            <a href="https://data.neracoos.org/erddap/legal.html">NERACOOS terms</a>
          </p>
        </Provider>

        <Provider source="ndbc" name="NOAA National Data Buoy Center">
          <p>
            NOAA’s National Data Buoy Center (NDBC) supplies observations and archives for{" "}
            <a href="https://www.ndbc.noaa.gov/station_page.php?station=44011">
              Georges Bank (44011)
            </a>{" "}
            and{" "}
            <a href="https://www.ndbc.noaa.gov/station_page.php?station=44027">Jonesport (44027)</a>
            .
          </p>
          <p>
            These data are in the public domain unless otherwise indicated. Surf Pulse charts and
            tables are independent of NOAA.{" "}
            <a href="https://www.weather.gov/disclaimer">National Weather Service terms</a>
          </p>
        </Provider>
      </div>
    </main>
  );
}
