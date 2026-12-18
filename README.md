# Surf Pulse 🌊

[Surf Pulse](https://surfpulse.app/) tracks surf conditions around Nova Scotia using wave,
wind and temperature readings from buoys and coastal weather stations across the Northwest Atlantic.

[Open the map](https://surfpulse.app/map) to compare conditions, then select a station to see
its charts and readings table. Star a station to add it to **My stations**. You can reorder
your list, choose units and switch between 12-hour and 24-hour time. The app saves these
choices in browser cookies, so you don't need an account.

## Run locally

You'll need Node.js 24, npm and curl.
The app can populate a local Cloudflare D1 database from public feeds without Cloudflare
credentials or access to production.

**1. Install dependencies, create the database and start the jobs Worker.** Run these
commands from the repository root and confirm the local migrations when prompted.

```sh
npm ci
npm run db:applymigrations
npm run dev:jobs
```

**2. Load station locations first, then readings.** In a second terminal, use the address
Wrangler printed. The default is `http://localhost:8787`. If that port is busy, run
`npm run dev:jobs -- --port 8790` and change the port in both commands below.

```sh
curl -fsS -X POST http://localhost:8787/api/scrape-stations
curl -fsS -X POST http://localhost:8787/api/scrape-observations
```

Check `total` in the first response and `stored` and `failed` in the second. Migrations
alone leave most stations without coordinates. If a feed was unavailable, you can rerun
either job. Wrangler simulates Cloudflare Access locally and does not run cron automatically.

**3. Start the app** in the second terminal from the repository root.

```sh
npm run dev
```

Open [localhost:5173](http://localhost:5173) or the URL printed by Vite. Look for Halifax
Harbour under **My stations**. Use the same URL in the iOS Simulator, or the **Network**
URL on a phone connected to the same Wi-Fi.

Both Workers share local data under `.wrangler/state`. You can stop the jobs Worker after
loading data. On subsequent visits, run `npm run dev` alone or restart the jobs Worker and
repeat the observations request for fresh readings.

### Try a past date

Import one week of Georges Bank readings into local D1, then open
[the January 4 table](http://localhost:5173/stations/ndbc/44011?view=table&date=2025-01-04).

```sh
npm run import-history -- --station ndbc:44011 --from 2025-01-01 --to 2025-01-08
```

Dates are UTC and the end date is exclusive. Existing readings are preserved. With no
arguments the script requests the past year for every tracked station. Use `--dry-run` to
fetch without writing. See [historical data import](docs/historical-data-import.md) for
archive coverage and gaps.

## Pages and data

| Address                           | What it shows                                                                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/`                               | My stations, initially Halifax Harbour, Osborne Head and Western Head                                             |
| `/map`                            | All tracked stations with known locations                                                                         |
| `/map/:source/:stationId`         | The map with a station open                                                                                       |
| `/data-sources`                   | Station providers, dataset links, licences and how Surf Pulse processes readings                                  |
| `/stations/:source/:stationId`    | A station's readings and history, e.g. [Halifax Harbour](https://surfpulse.app/stations/environment_canada/44258) |
| `/api/history/:source/:stationId` | The public JSON history used by charts and tables                                                                 |

Add `?view=table` to a station page or map selection to open the table. Add `?date=YYYY-MM-DD` to a
page to see a past day in your time zone. The map and station summaries show readings
from around local noon. Charts open centred on noon. Live pages refresh every ten minutes
while visible. In the installed app, pull down on **My stations** or a station page to refresh.

The [history API](app/routes/station-history.ts) accepts `before` for older pages, `until`
for a historical cutoff, or a `start` and `end` pair for a range of up to four days.
Successful responses include an HTTP `Link` header with `rel="describedby"` pointing to
the provider's section of [Data sources & licences](app/routes/data-sources.tsx).

### Station coverage

[The station list](app/lib/stations.ts) controls which stations appear in the app and
which observations the jobs Worker collects. The metadata job imports a wider catalogue.

| Source                                                   | Tracked stations                                                |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| [Environment Canada](lib/scrapers/environment-canada.ts) | Offshore buoys and land weather stations, using SWOB-ML reports |
| [Smart Atlantic](lib/scrapers/smart-atlantic.ts)         | Meagher's Beach, St. John's, Holyrood Bay and Hermitage Bay     |
| [NDBC](lib/scrapers/ndbc.ts)                             | Georges Bank and Jonesport                                      |
| [NERACOOS](lib/scrapers/neracoos.ts)                     | Jordan Basin (`M01`) and Eastern Maine Shelf (`I01`)            |
| [CANDHIS](lib/scrapers/candhis.ts)                       | Saint-Pierre and Miquelon (`97501`)                             |

Old NDBC links for `44037` and `44034` redirect to the corresponding NERACOOS stations.
Herring Cove, Red Island Shoal and the two Luna Ocean stations (Wine Harbour and Cross Island)
are paused. Saint John is retired. The live jobs skip these stations and keep their history.

Environment Canada buoy imports cover the last twelve hours, including reports from the
previous day. For the Chedabucto Bay buoys, the importer stores significant, peak, average
and maximum average wave heights separately. The map uses the latest wind and wave reports
separately because stations can report them at different times.

## Contributing

Work on a branch and open a pull request against `master`. Fork the repository first
if you don't have write access. Run these checks before opening your pull request.

```sh
npm run format:check
npm run lint:check
npm run typecheck
npm test
```

The Husky pre-commit hook runs `npm run precommit`, which formats files, applies ESLint
fixes, checks types and runs the tests. It then stages **all tracked changes** with
`git add -u`. Check for unrelated edits before committing.

| Task                                                           | Command                            |
| -------------------------------------------------------------- | ---------------------------------- |
| Apply Prettier or ESLint fixes                                 | `npm run format` or `npm run lint` |
| Generate a migration after changing [the schema](db/schema.ts) | `npm run db:makemigrations`        |
| Apply [migrations](db/migrations) locally                      | `npm run db:applymigrations`       |
| Build for production                                           | `npm run build`                    |
| Build and preview locally                                      | `npm run preview`                  |

### How the app fits together

- [The app Worker](workers/app.ts) renders [pages](app/routes.ts) on the server with
  React Router v8. The [UI](app/components) uses React, Tailwind CSS and MapLibre GL.
- [The jobs Worker](workers/jobs.ts) runs [jobs](app/jobs) that fetch and normalize
  [source data](lib/scrapers) into common units (km/h, metres and °C). Both Workers use
  Drizzle to access the same D1 database.
- [The app configuration](wrangler.jsonc) and [jobs configuration](wrangler.jobs.jsonc)
  define the `DB` binding. Only the jobs Worker has scheduled triggers.

## Jobs and deployment

The public app reads from D1. It never calls the manual jobs endpoints. In production,
cron runs independently of HTTP requests.

| Jobs Worker endpoint                                        | Purpose                                    | Production schedule (UTC) |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------- |
| `POST /api/scrape-stations`                                 | Update station metadata                    | Manual                    |
| `POST /api/scrape-observations`                             | Store recent readings                      | Every 10 minutes          |
| `POST /api/detect-reporting-interval`                       | Estimate when each station reports         | 00:17 and 12:17           |
| `POST /api/detect-available-fields`                         | Identify measurements each station reports | Manual                    |
| `GET /api/debug/station?source=environment_canada&id=44258` | Inspect recent readings and delays         | Manual                    |

### Production access

These commands require maintainer access. Keep **Access → All traffic** enabled on
`surf-pulse-jobs` for production and preview URLs, with an allow policy for the owner's
exact email. The Worker returns 403 if the Access context is missing.

For manual runs, use [cloudflared](https://developers.cloudflare.com/cloudflare-one/tutorials/cli/)
and sign in when prompted. **Both commands write to production.**

```sh
cloudflared access curl https://surf-pulse-jobs.pmdarrow.workers.dev/api/scrape-stations -X POST
cloudflared access curl https://surf-pulse-jobs.pmdarrow.workers.dev/api/scrape-observations -X POST
```

| Command                                                    | Effect                                                                                   |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `npm run db:applymigrations:prod`                          | Apply pending migrations to production D1                                                |
| `npm run deploy`                                           | Build and deploy the app Worker, then deploy the jobs Worker. Run migrations separately. |
| `npm run import-history -- --remote`                       | Import archived readings into production D1                                              |
| `npm run db:pull`                                          | **Replace local data** with an export from production                                    |
| `npm run pull-logs -- -w surf-pulse-jobs -f "2 hours ago"` | Read recent jobs logs. Use `-w surf-pulse` for app logs.                                 |

[The log script](scripts/pull-logs.ts) reads `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` from the environment and falls back to the 1Password CLI.
Use `-t` for an end time, `-l` for a result limit or `-j` for JSON.

## License

Surf Pulse's source code is available under the [MIT License](LICENSE).
Third-party station data and map tiles remain subject to their providers' terms.
