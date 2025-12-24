"""LunaOcean Wave Buoy Data Scraper.

Fetches real-time wave and weather observations from LunaOcean's Spotter buoys.

Documentation:
- Website: https://lunaocean.app/

Available Buoys (spotterBuoy type):
- SPOT-1285: Cross Island Buoy (Luna Sea Solutions)
- SPOT-31011C: Wine Harbour Buoy (Confederacy of Mainland Mi'kmaq)

Data Notes:
- API returns timeseries data with timestamps as Unix milliseconds
- Wave height is in feet, wind speed in knots, temperature in °C
- Wave/wind direction is in degrees
"""

from dataclasses import dataclass

import httpx

# API endpoints
POI_URL = "https://lunaocean.app/api/poi/1000100010"
TIMESERIES_URL = "https://lunaocean.app/api/timeseries/waveBuoy"


@dataclass
class BuoyInfo:
    """LunaOcean buoy metadata."""

    buoy_id: str
    location_name: str
    latitude: float
    longitude: float
    credit: str | None = None
    is_active: bool = True


@dataclass
class BuoyData:
    """LunaOcean Spotter buoy observation data."""

    buoy_id: str
    location_name: str | None = None
    timestamp_utc: int | None = None  # Unix timestamp in milliseconds
    latitude: float | None = None
    longitude: float | None = None
    sig_wave_height_ft: float | None = None
    peak_wave_period_s: float | None = None
    mean_wave_period_s: float | None = None
    wave_direction: float | None = None
    wind_speed_kts: float | None = None
    wind_direction: int | None = None
    sea_temp_c: float | None = None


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


def _extract_latest_value(series_data: list) -> tuple[int | None, float | None]:
    """Extract latest timestamp and value from series data.

    Args:
        series_data: List of data points, each is [timestamp, value] or [timestamp, value, direction]

    Returns:
        Tuple of (timestamp, value) from the latest data point.
    """
    if not series_data:
        return None, None

    latest = series_data[-1]
    if not latest or len(latest) < 2:
        return None, None

    return _get_int(latest[0]), _get_float(latest[1])


def _extract_latest_with_direction(
    series_data: list,
) -> tuple[int | None, float | None, int | None]:
    """Extract latest timestamp, value, and direction from series data.

    Args:
        series_data: List of data points, each is [timestamp, value, direction]

    Returns:
        Tuple of (timestamp, value, direction) from the latest data point.
    """
    if not series_data:
        return None, None, None

    latest = series_data[-1]
    if not latest or len(latest) < 3:
        return None, None, None

    return _get_int(latest[0]), _get_float(latest[1]), _get_int(latest[2])


def _parse_timeseries_response(buoy_id: str, data: list) -> BuoyData | None:
    """Parse the timeseries API response into a BuoyData object.

    Args:
        buoy_id: The buoy ID for reference.
        data: The parsed JSON response (list of chart data).

    Returns:
        BuoyData with the latest observation, or None if no data.
    """
    if not data:
        return None

    result = BuoyData(buoy_id=buoy_id)
    timestamp = None

    for chart in data:
        title = chart.get("title", "")
        series_list = chart.get("series", [])

        if title == "Wave Height":
            for series in series_list:
                if series.get("name") == "Significant Wave Height":
                    ts, val = _extract_latest_value(series.get("data", []))
                    if ts:
                        timestamp = ts
                    result.sig_wave_height_ft = val

        elif title == "Wave Period and Direction":
            for series in series_list:
                name = series.get("name", "")
                if "Peak Period" in name:
                    ts, val, direction = _extract_latest_with_direction(
                        series.get("data", [])
                    )
                    if ts:
                        timestamp = ts
                    result.peak_wave_period_s = val
                    result.wave_direction = _get_float(direction)
                elif "Mean Period" in name and "Peak" not in name:
                    _, val, _ = _extract_latest_with_direction(series.get("data", []))
                    result.mean_wave_period_s = val

        elif title == "Wind Speed and Direction":
            for series in series_list:
                name = series.get("name", "")
                if name == "Wind Speed":
                    ts, val = _extract_latest_value(series.get("data", []))
                    if ts:
                        timestamp = ts
                    result.wind_speed_kts = val
                elif name == "Wind Direction":
                    _, _, direction = _extract_latest_with_direction(
                        series.get("data", [])
                    )
                    result.wind_direction = direction

        elif title == "Sea Surface Temperature":
            for series in series_list:
                if series.get("name") == "Sea Surface Temperature":
                    ts, val = _extract_latest_value(series.get("data", []))
                    if ts:
                        timestamp = ts
                    result.sea_temp_c = val

    result.timestamp_utc = timestamp
    return result


async def fetch_buoy_data(buoy_id: str) -> BuoyData | None:
    """Fetch the latest real-time data from a LunaOcean Spotter buoy.

    Args:
        buoy_id: The Spotter buoy ID (e.g., "SPOT-31011C", "SPOT-1285").

    Returns:
        BuoyData with observation data, or None if fetch failed.
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First, get buoy info from POI endpoint to get metadata
            poi_response = await client.get(POI_URL)
            poi_response.raise_for_status()

            poi_data = poi_response.json()
            features = poi_data.get("features", [])

            # Find the buoy in the POI data
            buoy_info = None
            for feature in features:
                props = feature.get("properties", {})
                if props.get("buoyId") == buoy_id and props.get("buoyType") == "spotterBuoy":
                    coords = feature.get("geometry", {}).get("coordinates", [])
                    buoy_info = {
                        "buoyType": props.get("buoyType"),
                        "buoyId": props.get("buoyId"),
                        "buoySubclass": props.get("buoySubclass", "nan"),
                        "credit": props.get("credit", ""),
                        "locationName": props.get("locationName"),
                        "latitude": coords[1] if len(coords) > 1 else None,
                        "longitude": coords[0] if coords else None,
                    }
                    break

            if not buoy_info:
                return None

            # Fetch timeseries data
            response = await client.post(
                TIMESERIES_URL,
                json={
                    "buoyType": buoy_info["buoyType"],
                    "buoyId": buoy_info["buoyId"],
                    "buoySubclass": buoy_info["buoySubclass"],
                    "credit": buoy_info["credit"],
                },
            )
            response.raise_for_status()

            data = response.json()
            result = _parse_timeseries_response(buoy_id, data)

            if result:
                result.location_name = buoy_info["locationName"]
                result.latitude = buoy_info["latitude"]
                result.longitude = buoy_info["longitude"]

            return result

    except httpx.HTTPStatusError:
        return None
    except httpx.RequestError:
        return None


async def list_buoys() -> list[BuoyInfo]:
    """List all available LunaOcean Spotter buoys.

    Returns:
        A list of BuoyInfo objects for each active Spotter buoy.
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(POI_URL)
            response.raise_for_status()

            data = response.json()
            features = data.get("features", [])

            buoys = []
            for feature in features:
                props = feature.get("properties", {})
                if props.get("buoyType") == "spotterBuoy":
                    coords = feature.get("geometry", {}).get("coordinates", [])
                    buoys.append(
                        BuoyInfo(
                            buoy_id=props.get("buoyId", ""),
                            location_name=props.get("locationName", ""),
                            latitude=coords[1] if len(coords) > 1 else 0.0,
                            longitude=coords[0] if coords else 0.0,
                            credit=props.get("credit"),
                            is_active=props.get("isActive", True),
                        )
                    )

            return buoys

    except (httpx.HTTPStatusError, httpx.RequestError):
        return []

