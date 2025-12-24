"""SmartAtlantic Weather Data Scraper.

Fetches real-time weather and ocean observations from SmartAtlantic's ERDDAP server.

Documentation:
- ERDDAP tabledap: https://www.smartatlantic.ca/erddap/tabledap/documentation.html
- Dataset list: https://www.smartatlantic.ca/erddap/tabledap/allDatasets.html

Available Datasets (buoys and stations):
- SMA_halifax: Halifax Harbour buoy
- SMA_st_johns: St. John's buoy
- SMA_saint_john: Saint John buoy
- SMA_bay_of_exploits: Bay of Exploits buoy
- SMA_bonavista: Bonavista buoy
- Plus many more (wharves, shore stations, etc.)

Data Notes:
- API returns JSON with columnNames, columnTypes, columnUnits, and rows
- Time is returned as ISO 8601 string (e.g., "2025-12-23T23:53:01Z")
- Wind speed is in m/s, wave height in meters, temperature in °C
- Current speed is in mm/s
"""

from dataclasses import dataclass

import httpx


@dataclass
class StationData:
    """SmartAtlantic buoy/station observation data."""

    dataset_id: str
    station_name: str | None = None
    timestamp_utc: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    wind_speed_ms: float | None = None
    wind_gust_ms: float | None = None
    wind_dir: int | None = None
    wind_chill_c: float | None = None
    air_temp_c: float | None = None
    air_pressure_mbar: float | None = None
    humidity_pct: float | None = None
    dew_point_c: float | None = None
    humidex_c: float | None = None
    sea_temp_c: float | None = None
    sig_wave_height_m: float | None = None
    max_wave_height_m: float | None = None
    wave_period_s: float | None = None
    wave_direction: float | None = None
    wave_spread: float | None = None
    current_speed_mms: int | None = None
    current_direction: int | None = None
    tide_height_m: float | None = None


def _get_float(val: float | int | str | None) -> float | None:
    """Convert value to float, returning None for missing values."""
    if val is None:
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _get_int(val: float | int | str | None) -> int | None:
    """Convert value to int, returning None for missing values."""
    if val is None:
        return None
    try:
        return int(float(val))
    except (ValueError, TypeError):
        return None


def _get_str(val: str | None) -> str | None:
    """Return string or None for missing values."""
    if val is None:
        return None
    return str(val)


async def _get_dataset_fields(client: httpx.AsyncClient, dataset_id: str) -> list[str]:
    """Fetch the available fields for a dataset.

    Args:
        client: The HTTP client to use.
        dataset_id: The dataset ID.

    Returns:
        List of field names available in the dataset.
    """
    info_url = f"https://www.smartatlantic.ca/erddap/info/{dataset_id}/index.json"
    response = await client.get(info_url)
    response.raise_for_status()

    data = response.json()
    fields = []
    for row in data.get("table", {}).get("rows", []):
        if row[0] == "variable":
            fields.append(row[1])
    return fields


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
    query = f"?{','.join(fields)}&time>now-2hours&orderByMax(\"time\")"

    return base_url + query


def _parse_response(dataset_id: str, data: dict) -> StationData | None:
    """Parse the ERDDAP JSON response into a StationData object.

    Args:
        dataset_id: The dataset ID for reference.
        data: The parsed JSON response.

    Returns:
        StationData with the latest observation, or None if no data.
    """
    table = data.get("table", {})
    column_names = table.get("columnNames", [])
    rows = table.get("rows", [])

    if not rows:
        return None

    # Get the first (and should be only) row
    row = rows[0]

    # Build a dict mapping column names to values
    values = dict(zip(column_names, row))

    return StationData(
        dataset_id=dataset_id,
        station_name=_get_str(values.get("station_name")),
        timestamp_utc=_get_str(values.get("time")),
        latitude=_get_float(values.get("latitude")),
        longitude=_get_float(values.get("longitude")),
        # Wind
        wind_speed_ms=_get_float(values.get("wind_spd_avg")),
        wind_gust_ms=_get_float(values.get("wind_spd_max")),
        wind_dir=_get_int(values.get("wind_dir_avg")),
        wind_chill_c=_get_float(values.get("wind_chill")),
        air_temp_c=_get_float(values.get("air_temp_avg")),
        air_pressure_mbar=_get_float(values.get("air_pressure_avg")),
        humidity_pct=_get_float(values.get("air_humidity_avg")),
        dew_point_c=_get_float(values.get("air_dewpoint_avg")),
        humidex_c=_get_float(values.get("humidex")),
        sea_temp_c=_get_float(values.get("surface_temp_avg")),
        sig_wave_height_m=_get_float(values.get("wave_ht_sig")),
        max_wave_height_m=_get_float(values.get("wave_ht_max")),
        wave_period_s=_get_float(values.get("wave_period_max")),
        wave_direction=_get_float(values.get("wave_dir_avg")),
        wave_spread=_get_float(values.get("wave_spread_avg")),
        current_speed_mms=_get_int(values.get("curr_spd_avg")),
        current_direction=_get_int(values.get("curr_dir_avg")),
        tide_height_m=_get_float(values.get("tide_ht_avg")),
    )


async def fetch_station_data(dataset_id: str) -> StationData | None:
    """Fetch the latest real-time data from a SmartAtlantic station.

    Uses the SmartAtlantic ERDDAP tabledap API.

    Args:
        dataset_id: The ERDDAP dataset ID (e.g., "SMA_halifax", "SMA_st_johns").
                    Can be with or without "SMA_" prefix.

    Returns:
        StationData with observation data, or None if fetch failed.
    """
    # Normalize dataset ID - add SMA_ prefix if not present
    if not dataset_id.startswith("SMA_"):
        dataset_id = f"SMA_{dataset_id}"

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First, get available fields for this dataset
            fields = await _get_dataset_fields(client, dataset_id)

            if not fields:
                return None

            # Build URL with the available fields
            url = _build_erddap_url(dataset_id, fields)

            response = await client.get(url)
            response.raise_for_status()

            data = response.json()
            return _parse_response(dataset_id, data)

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

