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
from datetime import UTC, datetime

import httpx

from .base import ObservationData
from .parsing import parse_float, parse_int, parse_str, parse_timestamp

SOURCE = "environment_canada"


def _parse_swob_xml(root: ET.Element, name: str) -> str | None:
    """Find an element by name in SWOB XML and return its value."""
    for elem in root.iter():
        if elem.tag.endswith("element") and elem.get("name") == name:
            return elem.get("value")
    return None


async def fetch_buoy_data(station_id: str) -> ObservationData | None:
    """Fetch the latest real-time data for a marine buoy.

    Uses the Environment Canada MSC Datamart (SWOB-ML format).

    Args:
        station_id: The WMO station ID (e.g., "44258" for Halifax Harbour).
                    Will be converted to 7-digit extended format as required by the API.

    Returns:
        ObservationData with observation data, or None if fetch failed.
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

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # First, list the directory to find the latest observation file
            response = await client.get(base_url)
            response.raise_for_status()

            # Parse the directory listing to find XML files
            xml_files = re.findall(r'href="([^"]+swob\.xml)"', response.text)

            if not xml_files:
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

            return ObservationData(
                station_id=station_id,
                source=SOURCE,
                station_name=parse_str(get("stn_nam")),
                latitude=parse_float(get("lat")),
                longitude=parse_float(get("long")),
                timestamp=parse_timestamp(get("date_tm")),
                # Wind (already km/h)
                wind_speed_kmh=parse_float(get("avg_wnd_spd_pst10mts")),
                wind_gust_kmh=parse_float(get("max_wnd_spd_pst10mts")),
                wind_dir_deg=parse_int(get("avg_wnd_dir_pst10mts")),
                # Waves
                sig_wave_height_m=parse_float(get("avg_sig_wave_hgt_pst20mts")),
                sig_wave_period_s=parse_float(get("avg_sig_wave_pd_pst20mts")),
                max_wave_height_m=parse_float(get("max_wave_hgt_pst20mts")),
                peak_wave_period_s=parse_float(get("pk_wave_pd_pst20mts")),
                wave_dir_deg=parse_int(get("avg_pk_wave_dir_pst20mts")),
                # Temperature
                air_temp_c=parse_float(get("avg_air_temp_pst10mts")),
                sea_temp_c=parse_float(get("avg_sea_sfc_temp_pst10mts")),
                # Pressure (sea level)
                pressure_hpa=parse_float(get("avg_mslp_pst10mts")),
            )

    except httpx.HTTPStatusError:
        return None
    except httpx.RequestError:
        return None
    except ET.ParseError:
        return None


async def fetch_land_station_data(station_id: str) -> ObservationData | None:
    """Fetch the latest real-time data for a land-based weather station.

    Uses the Environment Canada MSC Datamart (SWOB-ML format).

    Args:
        station_id: The Transport Canada station ID (e.g., "AOS" for Osborne Head).
                    The "C" prefix will be added automatically if not present.

    Returns:
        ObservationData with observation data, or None if fetch failed.
    """
    # Ensure TC ID has the "C" prefix for Canadian stations
    tc_id = (
        "C" + station_id.upper() if not station_id.upper().startswith("C") else station_id.upper()
    )

    # URL for latest observation (simplest approach - no date directory needed)
    latest_url = f"https://dd.weather.gc.ca/today/observations/swob-ml/latest/{tc_id}-AUTO-swob.xml"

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

            return ObservationData(
                station_id=tc_id,
                source=SOURCE,
                station_name=parse_str(get("stn_nam")),
                latitude=parse_float(get("lat")),
                longitude=parse_float(get("long")),
                elevation_m=parse_float(get("stn_elev")),
                timestamp=parse_timestamp(get("date_tm")),
                # Temperature
                air_temp_c=parse_float(get("air_temp")),
                max_temp_1hr_c=parse_float(get("max_air_temp_pst1hr")),
                min_temp_1hr_c=parse_float(get("min_air_temp_pst1hr")),
                dew_point_c=parse_float(get("dwpt_temp")),
                # Humidity
                humidity_pct=parse_float(parse_int(get("rel_hum"))),
                # Wind (already km/h)
                wind_speed_kmh=parse_float(get("avg_wnd_spd_10m_pst10mts")),
                wind_gust_kmh=parse_float(get("max_wnd_spd_10m_pst1hr")),
                wind_dir_deg=parse_int(get("avg_wnd_dir_10m_pst10mts")),
                # Pressure (sea level)
                pressure_hpa=parse_float(get("mslp")),
                # Precipitation
                precip_1hr_mm=parse_float(get("pcpn_amt_pst1hr")),
                precip_24hr_mm=parse_float(get("pcpn_amt_pst24hrs")),
                snow_depth_cm=parse_float(get("avg_snw_dpth_pst5mts")),
            )

    except httpx.HTTPStatusError:
        return None
    except httpx.RequestError:
        return None
    except ET.ParseError:
        return None
