"""Environment Canada Weather Data Scraper.

Fetches real-time weather observations from Environment Canada's MSC Datamart
using the SWOB-ML (Surface Weather Observation Markup Language) format.

Documentation:
- SWOB-ML Datamart Guide: https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_swobdatamart_en/
- Observations Overview: https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_en/
- MSC Datamart: https://dd.weather.gc.ca/
- MSC GeoMet API: https://api.weather.gc.ca/

Station Lists (GeoMet API):
- All SWOB stations: https://api.weather.gc.ca/collections/swob-stations/items?f=json
- Marine stations: https://api.weather.gc.ca/collections/swob-marine-stations/items?f=json

Data Paths:
- Land stations (latest): https://dd.weather.gc.ca/today/observations/swob-ml/latest/{TC_ID}-AUTO-swob.xml
- Land stations (by date): https://dd.weather.gc.ca/today/observations/swob-ml/{YYYYMMDD}/{TC_ID}/
- Marine buoys (by date): https://dd.weather.gc.ca/today/observations/swob-ml/marine/moored-buoys/{YYYYMMDD}/{WMO_ID_7DIGIT}/

Data Notes:
- Buoys report hourly (at :05 past the hour)
- Wave data (pst20mts) is averaged over the preceding 20 minutes
- Wind data (pst10mts) is averaged over the preceding 10 minutes
"""

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx


@dataclass
class BuoyData:
    """Marine buoy observation data."""

    station_id: str
    station_name: str | None = None
    timestamp_utc: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    wind_speed_kmh: float | None = None
    wind_gust_kmh: float | None = None
    wind_dir: int | None = None
    sig_wave_height_m: float | None = None
    sig_wave_period_s: float | None = None
    max_wave_height_m: float | None = None
    peak_wave_period_s: float | None = None
    wave_direction: int | None = None
    air_temp_c: float | None = None
    sea_temp_c: float | None = None
    station_pressure_hpa: float | None = None
    sea_level_pressure_hpa: float | None = None


@dataclass
class LandStationData:
    """Land-based weather station observation data."""

    station_id: str
    station_name: str | None = None
    timestamp_utc: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    elevation_m: float | None = None
    air_temp_c: float | None = None
    max_temp_1hr_c: float | None = None
    min_temp_1hr_c: float | None = None
    dew_point_c: float | None = None
    rel_humidity_pct: int | None = None
    wind_speed_kmh: float | None = None
    wind_gust_kmh: float | None = None
    wind_dir: int | None = None
    station_pressure_hpa: float | None = None
    sea_level_pressure_hpa: float | None = None
    precip_1hr_mm: float | None = None
    precip_24hr_mm: float | None = None
    snow_depth_cm: float | None = None


def _get_float(val: str | None) -> float | None:
    """Convert string to float, returning None for missing values."""
    if val is None or val == "MSNG":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _get_int(val: str | None) -> int | None:
    """Convert string to int, returning None for missing values."""
    if val is None or val == "MSNG":
        return None
    try:
        return int(float(val))  # Handle "330.0" -> 330
    except (ValueError, TypeError):
        return None


def _get_str(val: str | None) -> str | None:
    """Return string or None for missing values."""
    if val is None or val == "MSNG":
        return None
    return val


def _parse_swob_xml(root: ET.Element, name: str) -> str | None:
    """Find an element by name in SWOB XML and return its value."""
    for elem in root.iter():
        if elem.tag.endswith("element") and elem.get("name") == name:
            return elem.get("value")
    return None


async def fetch_buoy_data(station_id: str) -> BuoyData | None:
    """Fetch the latest real-time data for a marine buoy.

    Uses the Environment Canada MSC Datamart (SWOB-ML format).

    Args:
        station_id: The WMO station ID (e.g., "44258" for Halifax Harbour).
                    Will be converted to 7-digit extended format as required by the API.

    Returns:
        BuoyData with observation data, or None if fetch failed.
    """
    # Convert 5-digit WMO ID to 7-digit extended format
    # e.g., "44258" -> "4400258" (first 2 digits + "00" + remaining 3 digits)
    if len(station_id) == 5:
        station_id_7digit = station_id[:2] + "00" + station_id[2:]
    else:
        station_id_7digit = station_id.zfill(7)

    # Get today's date in UTC
    today = datetime.now(UTC).strftime("%Y%m%d")

    # Base URL for marine buoy observations
    base_url = f"https://dd.weather.gc.ca/today/observations/swob-ml/marine/moored-buoys/{today}/{station_id_7digit}/"

    print(f"Fetching data for Buoy {station_id} from Environment Canada...")

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First, list the directory to find the latest observation file
            response = await client.get(base_url)
            response.raise_for_status()

            # Parse the directory listing to find XML files
            xml_files = re.findall(r'href="([^"]+swob\.xml)"', response.text)

            if not xml_files:
                print(f"No observations found for buoy {station_id} today.")
                return None

            # Get the latest file (last in the sorted list)
            latest_file = sorted(xml_files)[-1]
            xml_url = base_url + latest_file

            # Fetch the XML data
            xml_response = await client.get(xml_url)
            xml_response.raise_for_status()

            # Parse the XML
            root = ET.fromstring(xml_response.content)

            # Helper to get values from XML
            def get(name: str) -> str | None:
                return _parse_swob_xml(root, name)

            return BuoyData(
                station_id=station_id,
                station_name=_get_str(get("stn_nam")),
                timestamp_utc=_get_str(get("date_tm")),
                latitude=_get_float(get("lat")),
                longitude=_get_float(get("long")),
                wind_speed_kmh=_get_float(get("avg_wnd_spd_pst10mts")),
                wind_gust_kmh=_get_float(get("max_wnd_spd_pst10mts")),
                wind_dir=_get_int(get("avg_wnd_dir_pst10mts")),
                sig_wave_height_m=_get_float(get("avg_sig_wave_hgt_pst20mts")),
                sig_wave_period_s=_get_float(get("avg_sig_wave_pd_pst20mts")),
                max_wave_height_m=_get_float(get("max_wave_hgt_pst20mts")),
                peak_wave_period_s=_get_float(get("pk_wave_pd_pst20mts")),
                wave_direction=_get_int(get("avg_pk_wave_dir_pst20mts")),
                air_temp_c=_get_float(get("avg_air_temp_pst10mts")),
                sea_temp_c=_get_float(get("avg_sea_sfc_temp_pst10mts")),
                station_pressure_hpa=_get_float(get("avg_stn_pres_pst10mts")),
                sea_level_pressure_hpa=_get_float(get("avg_mslp_pst10mts")),
            )

    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            print(f"Buoy {station_id} not found. Check the station ID or the buoy may be offline.")
        else:
            print(f"API Request Failed: {e}")
        return None
    except httpx.RequestError as e:
        print(f"API Request Failed: {e}")
        return None
    except ET.ParseError as e:
        print(f"Failed to parse XML: {e}")
        return None


async def fetch_land_station_data(tc_id: str) -> LandStationData | None:
    """Fetch the latest real-time data for a land-based weather station.

    Uses the Environment Canada MSC Datamart (SWOB-ML format).

    Args:
        tc_id: The Transport Canada station ID (e.g., "AOS" for Osborne Head).
               The "C" prefix will be added automatically if not present.

    Returns:
        LandStationData with observation data, or None if fetch failed.
    """
    # Ensure TC ID has the "C" prefix for Canadian stations
    tc_id = "C" + tc_id.upper() if not tc_id.upper().startswith("C") else tc_id.upper()

    # URL for latest observation (simplest approach - no date directory needed)
    latest_url = f"https://dd.weather.gc.ca/today/observations/swob-ml/latest/{tc_id}-AUTO-swob.xml"

    print(f"Fetching data for Station {tc_id} from Environment Canada...")

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # Fetch the latest XML directly
            response = await client.get(latest_url)
            response.raise_for_status()

            # Parse the XML
            root = ET.fromstring(response.content)

            # Helper to get values from XML
            def get(name: str) -> str | None:
                return _parse_swob_xml(root, name)

            return LandStationData(
                station_id=tc_id,
                station_name=_get_str(get("stn_nam")),
                timestamp_utc=_get_str(get("date_tm")),
                latitude=_get_float(get("lat")),
                longitude=_get_float(get("long")),
                elevation_m=_get_float(get("stn_elev")),
                air_temp_c=_get_float(get("air_temp")),
                max_temp_1hr_c=_get_float(get("max_air_temp_pst1hr")),
                min_temp_1hr_c=_get_float(get("min_air_temp_pst1hr")),
                dew_point_c=_get_float(get("dwpt_temp")),
                rel_humidity_pct=_get_int(get("rel_hum")),
                wind_speed_kmh=_get_float(get("avg_wnd_spd_10m_pst10mts")),
                wind_gust_kmh=_get_float(get("max_wnd_spd_10m_pst1hr")),
                wind_dir=_get_int(get("avg_wnd_dir_10m_pst10mts")),
                station_pressure_hpa=_get_float(get("stn_pres")),
                sea_level_pressure_hpa=_get_float(get("mslp")),
                precip_1hr_mm=_get_float(get("pcpn_amt_pst1hr")),
                precip_24hr_mm=_get_float(get("pcpn_amt_pst24hrs")),
                snow_depth_cm=_get_float(get("avg_snw_dpth_pst5mts")),
            )

    except httpx.HTTPStatusError as e:
        if e.response.status_code == 404:
            print(f"Station {tc_id} not found. Check the station ID.")
        else:
            print(f"API Request Failed: {e}")
        return None
    except httpx.RequestError as e:
        print(f"API Request Failed: {e}")
        return None
    except ET.ParseError as e:
        print(f"Failed to parse XML: {e}")
        return None
