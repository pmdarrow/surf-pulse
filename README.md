# Surf Pulse

Aggregates real-time wave and wind observation data from Atlantic Canada sources for surf condition tracking.

## Data Sources

- **Environment Canada** — Marine buoys and land weather stations via MSC Datamart (SWOB-ML format)
- **SmartAtlantic** — Ocean observation buoys via ERDDAP API
- **LunaOcean** — Spotter wave buoys (Nova Scotia)

All observations are normalized to a common schema with standardized units (km/h, meters, Celsius, etc.).

## Setup

Requires Python 3.14+ and [uv](https://docs.astral.sh/uv/).

```bash
make install
```

## Demo

Fetches current observations from several stations and displays formatted output:

```bash
make run
```

## Development

```bash
make test       # Run tests
make check      # Lint, format check, typecheck, and test
make fix        # Auto-fix linting and formatting
```

