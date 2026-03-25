# Historical Data Import — Environment Canada Buoys

## Source: CIOOS Pacific ERDDAP (`ECCC_MSC_BUOYS`)

The CIOOS Pacific ERDDAP hosts a mirror of the full SWOB data from EC buoys — not the
stripped-down MEDS derivative that omits wave direction. It uses the same field names as
the SWOB XML we already scrape in `lib/scrapers/environment-canada.ts`.

**Base URL:** `https://data.cioospacific.ca/erddap/tabledap/ECCC_MSC_BUOYS`

**Example query (CSV):**

```
https://data.cioospacific.ca/erddap/tabledap/ECCC_MSC_BUOYS.csv
  ?wmo_synop_id,time,avg_pk_wave_dir_pst20mts,avg_sig_wave_hgt_pst20mts,
   avg_sig_wave_pd_pst20mts,pk_wave_pd_pst20mts,max_wave_hgt_pst20mts,
   avg_wnd_spd_pst10mts,max_wnd_spd_pst10mts,avg_wnd_dir_pst10mts,
   avg_mslp_pst10mts,avg_air_temp_pst10mts,avg_sea_sfc_temp_pst10mts
  &wmo_synop_id="44258"
  &time>=2024-06-01T00:00:00Z
  &time<=2024-07-01T00:00:00Z
  &orderBy("time")
```

Supports `.csv`, `.csv0` (no header), `.json`, `.mat`, `.nc`, etc.

## Wave direction availability

Wave direction (`avg_pk_wave_dir_pst20mts`) and sig wave height are only populated from
the dates below. Before these dates, only peak period, wind, temp, and pressure are
available — the buoy sensor configuration changed around this time.

| Station                 | Wave direction data from |
| ----------------------- | ------------------------ |
| 44258 (Halifax Harbour) | January 10, 2024         |
| 44150                   | May 7, 2024              |
| 44137                   | May 8, 2024              |
| 44139                   | May 9, 2024              |

The dataset overall goes back to September 2021 (wind, temp, pressure, peak period only).

## Field mapping to our schema

ERDDAP fields match the SWOB XML element names 1:1 — no translation needed.

| ERDDAP field                | ObservationData field | DB column            |
| --------------------------- | --------------------- | -------------------- |
| `avg_pk_wave_dir_pst20mts`  | `waveDirDeg`          | `wave_dir_deg`       |
| `avg_sig_wave_hgt_pst20mts` | `sigWaveHeightM`      | `sig_wave_height_m`  |
| `avg_sig_wave_pd_pst20mts`  | `sigWavePeriodS`      | `sig_wave_period_s`  |
| `pk_wave_pd_pst20mts`       | `peakWavePeriodS`     | `peak_wave_period_s` |
| `max_wave_hgt_pst20mts`     | `maxWaveHeightM`      | `max_wave_height_m`  |
| `avg_wnd_spd_pst10mts`      | `windSpeedKmh`        | `wind_speed_kmh`     |
| `max_wnd_spd_pst10mts`      | `windGustKmh`         | `wind_gust_kmh`      |
| `avg_wnd_dir_pst10mts`      | `windDirDeg`          | `wind_dir_deg`       |
| `avg_mslp_pst10mts`         | `pressureHpa`         | `pressure_hpa`       |
| `avg_air_temp_pst10mts`     | `airTempC`            | `air_temp_c`         |
| `avg_sea_sfc_temp_pst10mts` | `seaTempC`            | `sea_temp_c`         |

Units are already in our standard (km/h, metres, °C, hPa, degrees).

## Why not the other sources?

- **NDBC historical:** Mirrors EC buoy data but the MWD (mean wave direction) column is
  all `MM` (missing) for Canadian buoys. NDBC receives the data without direction.
- **DFO MEDS CSV / ERDDAP (`DFO_MEDS_BUOYS`):** Has wave height and period going back
  to 2000, but no wave direction in the derived CSV. Directional data exists only in raw
  Co-Quad spectral files which would need signal processing to extract direction.
- **EC SWOB Datamart:** Only retains the last 30 days.
- **EC Climate Historical API (`climate-hourly`):** Land stations only, no marine buoys.

## Implementation notes

- Same source (`environment_canada`) and station IDs — imports will dedup against
  existing rows via `onConflictDoNothing` on `(station_id, source, timestamp)`.
- ERDDAP supports pagination via `orderBy("time")` with time range constraints.
  Chunk by month to keep response sizes manageable.
- Run as a local `vite-node` script (like `scripts/pull-db.ts`), not inside a Worker.
- Rate limiting is not a concern — ERDDAP is designed for bulk scientific data access.
