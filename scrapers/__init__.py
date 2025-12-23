"""Scrapers for ocean wave and wind observation data sources."""

from scrapers.environment_canada import (
    BuoyData,
    LandStationData,
    fetch_buoy_data,
    fetch_land_station_data,
)

__all__ = [
    "BuoyData",
    "LandStationData",
    "fetch_buoy_data",
    "fetch_land_station_data",
]
