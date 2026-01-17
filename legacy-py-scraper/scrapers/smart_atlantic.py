"""SmartAtlantic Weather Data Scraper.

Fetches real-time weather and ocean observations from SmartAtlantic's ERDDAP server.

Documentation:
- ERDDAP docs : https://www.smartatlantic.ca/erddap/tabledap/documentation.html
- Field definitions: https://www.smartatlantic.ca/erddap/tabledap/SMA_halifax.html
- Dataset list: https://www.smartatlantic.ca/erddap/tabledap/allDatasets.html

Available Datasets (buoys and stations):
- SMA_halifax: Halifax Harbour buoy
- SMA_st_johns: St. John's buoy
- SMA_saint_john: Saint John buoy
- SMA_bay_of_exploits: Bay of Exploits buoy
- SMA_bonavista: Bonavista buoy
- Plus many more (wharves, shore stations, etc.)

Reporting Intervals:
- Herring Cove buoy: every 30 minutes (at :23 and :53)
"""

from datetime import datetime
from typing import Any

import httpx
from pygeomag import GeoMag

from .base import ObservationData
from .parsing import (
    mms_to_ms,
    ms_to_kmh,
    parse_float,
    parse_int,
    parse_str,
    parse_timestamp,
)

SOURCE = "smart_atlantic"

# Singleton GeoMag instance for calculating magnetic declination
_geomag = GeoMag()


def _get_declination(lat: float, lon: float) -> float:
    """Calculate magnetic declination for a given location.

    Uses the World Magnetic Model (WMM) via pygeomag.

    Args:
        lat: Latitude in decimal degrees.
        lon: Longitude in decimal degrees.

    Returns:
        Magnetic declination in degrees (negative = west).
    """
    # Use current year as decimal (e.g., 2025.5 for mid-2025)
    now = datetime.now()
    decimal_year = now.year + (now.timetuple().tm_yday - 1) / 365.0
    result = _geomag.calculate(glat=lat, glon=lon, alt=0, time=decimal_year)
    return result.d


def _magnetic_to_true(
    magnetic_deg: int | None, lat: float | None, lon: float | None
) -> int | None:
    """Convert magnetic bearing to true bearing.

    Applies magnetic declination correction based on location and normalizes to 0-360°.

    Args:
        magnetic_deg: Magnetic bearing in degrees.
        lat: Latitude of the observation point.
        lon: Longitude of the observation point.

    Returns:
        True bearing in degrees, or None if inputs are missing.
    """
    if magnetic_deg is None or lat is None or lon is None:
        return None
    declination = _get_declination(lat, lon)
    true_deg = magnetic_deg + declination
    # Normalize to 0-360
    return int(true_deg % 360)


async def _get_dataset_info(
    client: httpx.AsyncClient, dataset_id: str
) -> tuple[list[str], str | None]:
    """Fetch the available fields and metadata for a dataset.

    Args:
        client: The HTTP client to use.
        dataset_id: The dataset ID.

    Returns:
        Tuple of (field names, long_name or None).
    """
    info_url = f"https://www.smartatlantic.ca/erddap/info/{dataset_id}/index.json"
    response = await client.get(info_url)
    response.raise_for_status()

    data = response.json()
    fields = []
    long_name = None

    for row in data.get("table", {}).get("rows", []):
        if row[0] == "variable":
            fields.append(row[1])
        elif row[0] == "attribute" and row[1] == "NC_GLOBAL" and row[2] == "title":
            long_name = row[4]

    return fields, long_name


def _build_erddap_url(dataset_id: str, fields: list[str]) -> str:
    """Build an ERDDAP tabledap URL for fetching the latest observation.

    Args:
        dataset_id: The dataset ID (e.g., "SMA_halifax").
        fields: List of field names to request.

    Returns:
        The URL for fetching JSON data.
    """
    base_url = f"https://www.smartatlantic.ca/erddap/tabledap/{dataset_id}.json"

    # Build the query:
    # - Request specified fields
    # - Filter to last 2 hours using ERDDAP's relative time syntax
    # - Get the row with maximum time value (latest observation)
    query = f'?{",".join(fields)}&time>now-2hours&orderByMax("time")'

    return base_url + query


def _parse_response(
    dataset_id: str, data: dict[str, Any], long_name: str | None = None
) -> ObservationData | None:
    """Parse the ERDDAP JSON response into an ObservationData object.

    Args:
        dataset_id: The dataset ID for reference.
        data: The parsed JSON response.
        long_name: Optional friendly station name from metadata.

    Returns:
        ObservationData with the latest observation, or None if no data.
    """
    table = data.get("table", {})
    column_names = table.get("columnNames", [])
    rows = table.get("rows", [])

    if not rows:
        return None

    # Get the first (and should be only) row
    row = rows[0]

    values = dict(zip(column_names, row, strict=True))

    # Parse raw values
    wind_speed_ms = parse_float(values.get("wind_spd_avg"))
    wind_gust_ms = parse_float(values.get("wind_spd_max"))
    current_speed_mms = parse_int(values.get("curr_spd_avg"))
    latitude = parse_float(values.get("latitude"))
    longitude = parse_float(values.get("longitude"))

    # station_name in the data is actually the station ID (e.g., "smb_halifax")
    # title from metadata is the friendly name (e.g., "Halifax Ocean Terminals: Pier 9C")
    station_id = parse_str(values.get("station_name")) or dataset_id

    return ObservationData(
        station_id=station_id,
        source=SOURCE,
        station_name=long_name,
        timestamp=parse_timestamp(values.get("time")),
        latitude=latitude,
        longitude=longitude,
        wind_speed_kmh=ms_to_kmh(wind_speed_ms),
        wind_gust_kmh=ms_to_kmh(wind_gust_ms),
        wind_dir_deg=_magnetic_to_true(parse_int(values.get("wind_dir_avg")), latitude, longitude),
        wind_chill_c=parse_float(values.get("wind_chill")),
        air_temp_c=parse_float(values.get("air_temp_avg")),
        dew_point_c=parse_float(values.get("air_dewpoint_avg")),
        humidex_c=parse_float(values.get("humidex")),
        sea_temp_c=parse_float(values.get("surface_temp_avg")),
        humidity_pct=parse_float(values.get("air_humidity_avg")),
        pressure_hpa=parse_float(values.get("air_pressure_avg")),
        sig_wave_height_m=parse_float(values.get("wave_ht_sig")),
        max_wave_height_m=parse_float(values.get("wave_ht_max")),
        max_wave_period_s=parse_float(values.get("wave_period_max")),
        wave_dir_deg=_magnetic_to_true(
            parse_int(parse_float(values.get("wave_dir_avg"))), latitude, longitude
        ),
        wave_spread_deg=parse_float(values.get("wave_spread_avg")),
        current_speed_ms=mms_to_ms(parse_float(current_speed_mms)),
        current_dir_deg=_magnetic_to_true(
            parse_int(values.get("curr_dir_avg")), latitude, longitude
        ),
        tide_height_m=parse_float(values.get("tide_ht_avg")),
    )


async def fetch_station_data(dataset_id: str) -> ObservationData | None:
    """Fetch the latest real-time data from a SmartAtlantic station.

    Uses the SmartAtlantic ERDDAP tabledap API.

    Args:
        dataset_id: The ERDDAP dataset ID (e.g., "SMA_halifax", "SMA_st_johns").
                    Can be with or without "SMA_" prefix.

    Returns:
        ObservationData with observation data, or None if fetch failed.
    """
    # Normalize dataset ID - add SMA_ prefix if not present
    if not dataset_id.startswith("SMA_"):
        dataset_id = f"SMA_{dataset_id}"

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First, get available fields and metadata for this dataset
            fields, long_name = await _get_dataset_info(client, dataset_id)

            if not fields:
                return None

            # Build URL with the available fields
            url = _build_erddap_url(dataset_id, fields)

            response = await client.get(url)
            response.raise_for_status()

            data = response.json()
            return _parse_response(dataset_id, data, long_name)

    except httpx.HTTPStatusError:
        return None
    except httpx.RequestError:
        return None


async def list_datasets() -> list[str]:
    """List all available SmartAtlantic datasets.

    Returns:
        A list of dataset IDs (e.g., ["SMA_halifax", "SMA_st_johns", ...]).
    """
    url = "https://www.smartatlantic.ca/erddap/tabledap/allDatasets.json?datasetID"

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(url)
            response.raise_for_status()

            data = response.json()
            rows = data.get("table", {}).get("rows", [])

            # Filter to only SMA_ datasets
            return [row[0] for row in rows if row[0].startswith("SMA_")]

    except (httpx.HTTPStatusError, httpx.RequestError):
        return []
