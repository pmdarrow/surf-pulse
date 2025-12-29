# Surf Pulse 🌊

A surf conditions tracker that aggregates wave and wind data from multiple sources to help make informed surf decisions for Nova Scotia.

**Live:** https://surf-pulse.pmdarrow.workers.dev

## Data Sources

Surf Pulse scrapes and normalizes data from three sources:

- **Environment Canada** — Buoys and land weather stations (NDBC/MEDS format)
- **Smart Atlantic** — Halifax-area buoy data
- **Luna Ocean** — Sofar Spotter buoys

All data is normalized to consistent units (km/h, meters, Celsius, etc.) and stored in a unified schema.

## Tech Stack

- **Runtime:** Cloudflare Workers
- **Database:** Cloudflare D1 (SQLite)
- **Frontend:** React Router v7 + TailwindCSS
- **ORM:** Drizzle
- **Scraping:** Cron-triggered every 10 minutes

## Development

### Prerequisites

- Node.js 22+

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

### Commands

| Command             | Description                                    |
| ------------------- | ---------------------------------------------- |
| `npm run dev`       | Start dev server with HMR                      |
| `npm run build`     | Build for production                           |
| `npm run deploy`    | Build and deploy to Cloudflare                 |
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

## Project Structure

```
webapp/
├── app/                    # React Router app
│   ├── components/         # React components
│   └── routes/             # Page routes and API endpoints
├── db/
│   ├── schema.ts           # Drizzle schema
│   └── migrations/         # D1 migrations
├── lib/
│   └── scrapers/           # Data source scrapers
├── workers/
│   └── app.ts              # Cloudflare Worker entry (handles cron)
└── wrangler.jsonc          # Cloudflare config
```

## API Endpoints

- `GET /api/scrape-stations` — Fetch and store station metadata from all sources
- `GET /api/scrape-observations` — Fetch latest observations for configured stations
