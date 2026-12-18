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
import { findTrackedStation, type Source } from "@/lib/stations";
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
      <Card className="gap-2.5 rounded-2xl border-card-edge p-4 text-sm leading-relaxed text-pretty text-muted-foreground shadow-card sm:p-5 [&_a]:text-accent-foreground [&_a]:underline [&_a]:decoration-primary/60 [&_a]:underline-offset-2 [&_a:hover]:decoration-current">
        <h2 className="text-lg leading-6 font-semibold text-balance text-foreground">{name}</h2>
        {children}
      </Card>
    </section>
  );
}

function Terms({ children }: { children: ReactNode }) {
  return (
    <footer className="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-t border-card-edge pt-2.5">
      {children}
    </footer>
  );
}

function SmartAtlanticDataset({ id }: { id: string }) {
  const station = findTrackedStation("smart_atlantic", id);
  return (
    <a href={`https://www.smartatlantic.ca/erddap/info/${id}/index.html`}>
      {station?.displayName ?? id}
    </a>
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
        <div className="space-y-1.5">
          <h1 className="text-2xl leading-8 font-medium">Data sources &amp; licences</h1>
          <p className="text-sm leading-relaxed text-pretty text-muted-foreground">
            Surf Pulse relies on station data from the providers credited below.
          </p>
        </div>

        <Provider source="environment_canada" name="Environment and Climate Change Canada">
          <p>
            ECCC publishes{" "}
            <a href="https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_swobdatamart_en/">
              weather and buoy observations
            </a>{" "}
            and <a href="https://api.weather.gc.ca/collections/climate-hourly">hourly records</a>,
            including readings from the Department of National Defence (DND) and NAV CANADA.
          </p>
          <p>
            <span className="font-medium text-foreground">Marine buoys</span> · Data provided by
            ECCC. All rights reserved.
          </p>
          <Terms>
            <p>
              Contains information licenced under the{" "}
              <a href="https://eccc-msc.github.io/open-data/licence/readme_en/">
                Data Server End-use Licence of Environment and Climate Change Canada
              </a>
              .
            </p>
            <p>
              <span className="font-medium text-foreground">Buoy archives</span> ·{" "}
              <a href="https://data.cioospacific.ca/erddap/info/ECCC_MSC_BUOYS/index.html">ECCC</a>{" "}
              and{" "}
              <a href="https://data.cioospacific.ca/erddap/info/DFO_MEDS_BUOYS/index.html">
                Fisheries and Oceans Canada
              </a>{" "}
              via CIOOS Pacific. Contains information licensed under the{" "}
              <a href="https://open.canada.ca/en/open-government-licence-canada/">
                Open Government Licence – Canada
              </a>
              .
            </p>
          </Terms>
        </Provider>

        <Provider source="smart_atlantic" name="SmartAtlantic">
          <p>
            Xeos Technologies provides wave data for{" "}
            <SmartAtlanticDataset id="SmartAtlantic_XEOS_hkb_buoy" />, with contributions from the
            Canadian Coast Guard.
          </p>
          <p>
            Memorial University’s Marine Institute provides readings from{" "}
            <SmartAtlanticDataset id="SMA_st_johns" />,{" "}
            <SmartAtlanticDataset id="SMA_Holyrood_Buoy2" /> and{" "}
            <SmartAtlanticDataset id="SMA_MAMKA_Buoy" />.
          </p>
          <p>Surf Pulse converts units and adjusts directional measurements for consistency.</p>
          <Terms>
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            <a href="https://www.smartatlantic.ca/terms.html">SmartAtlantic terms</a>
          </Terms>
        </Provider>

        <Provider source="candhis" name="Candhis">
          <p>
            DTAM 975 and Cerema provide wave observations for{" "}
            <a href={CANDHIS_STATION.webUrl}>{CANDHIS_STATION.stationName}</a>.
          </p>
          {candhis && (
            <p className="text-balance">
              {candhis.observed === candhis.fetched
                ? `Latest reading taken and retrieved on ${candhis.observed}.`
                : `Latest reading taken on ${candhis.observed}, retrieved on ${candhis.fetched}.`}
            </p>
          )}
          <Terms>
            <a href="https://www.data.gouv.fr/pages/legal/licences/etalab-2-0">
              Etalab Open Licence 2.0
            </a>
            <a href="https://candhis.cerema.fr/doc/01_Utilisation.fr.pdf">
              Candhis terms (PDF, French)
            </a>
          </Terms>
        </Provider>

        <Provider source="neracoos" name="NERACOOS">
          <p>The University of Maine supplies weather, wave and water temperature readings.</p>
          <details>
            <summary className="cursor-pointer font-medium text-foreground">Buoy datasets</summary>
            <ul className="mt-2 space-y-2">
              {Object.entries(NERACOOS_BUOYS).map(([id, { name }]) => (
                <li key={id} className="flex flex-wrap gap-x-4 gap-y-1">
                  <span className="basis-full font-medium text-foreground">
                    {name} ({id})
                  </span>
                  {[
                    ["met", "Weather"],
                    ["waves", "Waves"],
                    ["ocean_001m", "Water temperature"],
                  ].map(([dataset, label]) => (
                    <a
                      key={dataset}
                      href={`https://data.neracoos.org/erddap/info/${id}_${dataset}/index.html`}
                      aria-label={`${label} at ${name}`}
                    >
                      {label}
                    </a>
                  ))}
                </li>
              ))}
            </ul>
          </details>
          <Terms>
            <a href="https://data.neracoos.org/erddap/legal.html">NERACOOS terms</a>
          </Terms>
        </Provider>

        <Provider source="ndbc" name="NOAA National Data Buoy Center">
          <p>
            Buoy observations from{" "}
            <a href="https://www.ndbc.noaa.gov/station_page.php?station=44011">Georges Bank</a> and{" "}
            <a href="https://www.ndbc.noaa.gov/station_page.php?station=44027">Jonesport</a> are in
            the public domain unless otherwise indicated.
          </p>
          <Terms>
            <a href="https://www.weather.gov/disclaimer">National Weather Service terms</a>
          </Terms>
        </Provider>
      </div>
    </main>
  );
}
