# Surf Pulse 🌊

A surf conditions tracker that aggregates wave and wind data from multiple sources to help make informed surf decisions for Nova Scotia.

**Live:** https://surf-pulse.pmdarrow.workers.dev

## Data Sources

Surf Pulse scrapes and normalizes data from these sources:

- **Environment Canada** — Buoys and land weather stations (NDBC/MEDS format)
- **Smart Atlantic** — Atlantic Canada buoy data
- **Luna Ocean** — Sofar Spotter buoys
- **NDBC** — Gulf of Maine and Georges Bank buoys
- **Candhis (Cerema / DTAM 975)** — Saint-Pierre and Miquelon wave observations

All data is normalized to consistent units (km/h, meters, Celsius, etc.) and stored in a unified schema.

## Tech Stack

- **Runtime:** Cloudflare Workers (2 workers: app + jobs)
- **Database:** Cloudflare D1 (SQLite)
- **Frontend:** React Router v8 + TailwindCSS
- **ORM:** Drizzle
- **Scraping:** Cron-triggered every 10 minutes via jobs worker

## Development

### Prerequisites

- Node.js 22.22+ (or Node.js 24 LTS)

### Setup

```bash
npm install
npm run db:applymigrations   # Set up local D1 database
npm run db:pull              # Copy production data to local (optional)
```

### Run locally

```bash
npm run dev
```

App runs at `http://localhost:5173`

Use that address in the iOS simulator. On an iPhone connected to the same Wi-Fi as your Mac,
use the `Network` address printed by the dev server.

### Pages

Every screen has an address that can be bookmarked or shared.

| Address                        | Shows                                             |
| ------------------------------ | ------------------------------------------------- |
| `/`                            | My stations: your starred stations and readings   |
| `/stations/:source/:stationId` | One station's charts; add `?view=table` for table |
| `/map`                         | All stations on the map                           |
| `/map/:source/:stationId`      | The map with a station's card open                |

Add `?date=YYYY-MM-DD` to any of them for a past day. Past days show each station's reading
from around noon, and charts open centred on noon.

### Commands

| Command             | Description                                    |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | Start dev server with HMR                      |
| `npm run dev:jobs`  | Start jobs worker locally                      |
| `npm run build`     | Build for production                           |
| `npm run deploy`    | Build and deploy all workers to Cloudflare     |
| `npm run test`      | Run tests                                      |
| `npm run format`    | Format code with Prettier                      |
| `npm run lint`      | Lint and auto-fix                              |
| `npm run typecheck` | Type check                                     |
| `npm run precommit` | Run all checks (format, lint, typecheck, test) |

### Database Commands

| Command                           | Description                             |
| --------------------------------- | --------------------------------------- |
| `npm run db:makemigrations`       | Generate migrations from schema changes |
| `npm run db:applymigrations`      | Apply migrations locally                |
| `npm run db:applymigrations:prod` | Apply migrations to production          |
| `npm run db:pull`                 | Copy production data to local DB        |

### Debugging

| Command                                                                                              | Description                         |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `npm run pull-logs -- -w surf-pulse-jobs -f "2 hours ago"`                                           | Pull recent jobs worker logs        |
| `npm run pull-logs -- -w surf-pulse -f "1 hour ago"`                                                 | Pull recent app worker logs         |
| `npm run pull-logs -- -w surf-pulse-jobs -f "2025-01-24T10:00:00Z" -t "2025-01-24T12:00:00Z" -l 500` | Pull logs for a specific time range |

## Project Structure

```
surf-pulse/
├── app/                    # React Router app
│   ├── components/         # React components
│   ├── jobs/               # Scraper job definitions
│   └── routes/             # Page routes
├── db/
│   ├── schema.ts           # Drizzle schema
│   └── migrations/         # D1 migrations
├── lib/
│   └── scrapers/           # Data source scrapers
├── workers/
│   ├── app.ts              # Main app worker (serves frontend)
│   └── jobs.ts             # Jobs worker (cron + scraper endpoints)
├── wrangler.jsonc          # Main app Cloudflare config
└── wrangler.jobs.jsonc     # Jobs worker Cloudflare config
```

## Workers

The app is split into two Cloudflare Workers for separate analytics tracking:

- **surf-pulse** — Main app serving the frontend
- **surf-pulse-jobs** — Handles cron triggers and scraper API endpoints

## Manual jobs

The jobs Worker requires Cloudflare Access for every HTTP request. Cron triggers run
independently. The public app does not call these endpoints.

| Endpoint                                                    | Description                                       |
| ----------------------------------------------------------- | ------------------------------------------------- |
| `POST /api/scrape-stations`                                 | Fetch and store station metadata from all sources |
| `POST /api/scrape-observations`                             | Fetch latest observations for configured stations |
| `POST /api/detect-reporting-interval`                       | Recalculate reporting intervals                   |
| `POST /api/detect-available-fields`                         | Recalculate the fields available at each station  |
| `GET /api/debug/station?source=environment_canada&id=44258` | Inspect recent observations                       |

### Triggering locally

Wrangler simulates Access locally through `access.dev` in `wrangler.jobs.jsonc`.
Use the local D1 database for development.

```bash
# Start the jobs worker
npm run dev:jobs

# In another terminal, trigger scrapers
curl -X POST http://localhost:8787/api/scrape-stations
curl -X POST http://localhost:8787/api/scrape-observations
```

### Triggering in production

In Cloudflare, protect the jobs Worker under **Access → All traffic** with an
allow policy for the owner's exact email. This covers production and preview URLs.
Without an authenticated Access context the Worker returns 403.

For manual runs, use [cloudflared](https://developers.cloudflare.com/cloudflare-one/tutorials/cli/)
and sign in when prompted. These commands write to the production database.

```bash
cloudflared access curl https://surf-pulse-jobs.pmdarrow.workers.dev/api/scrape-stations -X POST
cloudflared access curl https://surf-pulse-jobs.pmdarrow.workers.dev/api/scrape-observations -X POST
```

## Station coverage

The default table, map, and observation importer use the active list in `app/lib/stations.ts`.
Herring Cove, Red Island Shoal, Cross Island, and Wine Harbour are paused there and excluded from imports,
including station metadata updates. Their historical data and scraper support are retained.
Re-enable them explicitly if they return; there is no automatic restart date.

Environment Canada buoy imports include the available reports from the last twelve hours,
including previous-day archives. Chedabucto's significant, peak, average, and maximum average
wave statistics are stored separately, as is maximum average wind speed. The map uses the
latest wind and wave reports separately and shows their observation ages in station details.

Saint-Pierre and Miquelon (97501) is imported from the
[public Candhis station page](https://candhis.cerema.fr/_public_/campagne.php?Y2FtcD05NzUwMQ==).
The page publishes observations from Cerema and DTAM 975 under the
[Etalab Open Licence](https://candhis.cerema.fr/doc/01_Utilisation.fr.pdf).
