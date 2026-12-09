# Historical Data Import

Past readings are imported with a local script, not the jobs Worker:

```
npm run import-history -- --from 2025-01-01 [--to 2026-01-01] [--station ndbc:44011] [--remote] [--dry-run]
```

It defaults to every tracked station, the past year, and the local database. Readings
already stored are kept, so ranges can overlap and a failed run can be repeated.

| Source                   | Archive                                  | Goes back to               |
| ------------------------ | ---------------------------------------- | -------------------------- |
| Environment Canada buoys | CIOOS Pacific ERDDAP, then MEDS (below)  | 1988-2003; 2019 (44488/9)  |
| Environment Canada land  | GeoMet `climate-hourly`, hourly          | decades                    |
| NDBC                     | yearly + monthly stdmet files, realtime2 | 1984 (44011), 2003 (44027) |
| NERACOOS                 | its ERDDAP, the full record              | 2003 (M01), 2001 (I01)     |
| Smart Atlantic           | its ERDDAP, the full record              | 2013-2025 by buoy          |
| CANDHIS                  | the station page's archive view          | Nov 2011, to last month    |
| Luna Ocean               | none: the API only serves recent days    | -                          |

NERACOOS owns Jordan Basin (M01, NDBC 44037) and Eastern Maine Shelf (I01, NDBC 44034),
and is their source here: NDBC keeps only a few months of them and relays fewer
readings. Its ERDDAP has weather every 10 minutes, waves hourly with direction and sea
temperature every 30 minutes. Readings its quality checks mark suspect or failed are
dropped.

Gaps: The land station archive has no gusts, reports wind direction to the nearest 10°,
and gives station rather than sea-level pressure, so pressure is not imported for land
stations.

## Environment Canada buoys

### Source: CIOOS Pacific ERDDAP (`ECCC_MSC_BUOYS`)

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

### Wave direction availability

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

### Field mapping to our schema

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

### Why not the other sources?

- **NDBC historical:** Mirrors EC buoy data but the MWD (mean wave direction) column is
  all `MM` (missing) for Canadian buoys. NDBC receives the data without direction.
- **DFO MEDS ERDDAP (`DFO_MEDS_BUOYS`):** Used for months the SWOB mirror doesn't cover.
  Hourly wind (1°, with gusts), sea-level pressure, temperatures, significant and max
  wave height and peak period, from 1988 (44137, 44139), 2000 (44258) and 2003 (44150).
  It has no wave direction and no Chedabucto Bay buoys. Directional data exists only in
  raw Co-Quad spectral files which would need signal processing to extract direction.
  Values of 10000 mean missing, and wave readings flagged 3 or 4 (doubtful, wrong) are
  dropped. The buoys have multi-month outages, e.g. 44258 from mid-2020 into 2021.
- **EC SWOB Datamart:** Only retains the last 30 days.
- **EC Climate Historical API (`climate-hourly`):** Land stations only, no marine buoys.
