"""Demo script for testing scrapers during development."""

import asyncio

from scrapers.environment_canada import (
    BuoyData,
    LandStationData,
    fetch_buoy_data,
    fetch_land_station_data,
)


def format_value(value: float | int | None, unit: str, precision: int = 1) -> str:
    """Format a value with unit, handling None values."""
    if value is None:
        return "N/A"
    if isinstance(value, float):
        return f"{value:.{precision}f} {unit}"
    return f"{value} {unit}"


def print_buoy_data(data: BuoyData) -> None:
    """Print formatted buoy observation data."""
    print(f"\n--- Marine Buoy: {data.station_name} ---")
    print(f"Time (UTC):       {data.timestamp_utc}")
    print(f"Location:         {data.latitude}°N, {data.longitude}°W")
    print()
    print("Wind:")
    print(f"  Speed:          {format_value(data.wind_speed_kmh, 'km/h')}")
    print(f"  Gust:           {format_value(data.wind_gust_kmh, 'km/h')}")
    print(f"  Direction:      {format_value(data.wind_dir, '°')}")
    print()
    print("Waves:")
    print(f"  Sig. Height:    {format_value(data.sig_wave_height_m, 'm')}")
    print(f"  Sig. Period:    {format_value(data.sig_wave_period_s, 's')}")
    print(f"  Max Height:     {format_value(data.max_wave_height_m, 'm')}")
    print(f"  Peak Period:    {format_value(data.peak_wave_period_s, 's')}")
    print(f"  Direction:      {format_value(data.wave_direction, '°')}")
    print()
    print("Atmosphere:")
    print(f"  Air Temp:       {format_value(data.air_temp_c, '°C')}")
    print(f"  Sea Temp:       {format_value(data.sea_temp_c, '°C')}")
    print(f"  Station:        {format_value(data.station_pressure_hpa, 'hPa')}")
    print(f"  Sea Level:      {format_value(data.sea_level_pressure_hpa, 'hPa')}")


def print_land_station_data(data: LandStationData) -> None:
    """Print formatted land station observation data."""
    print(f"\n--- Weather Station: {data.station_name} ---")
    print(f"Time (UTC):       {data.timestamp_utc}")
    print(f"Location:         {data.latitude}°N, {data.longitude}°W")
    print(f"Elevation:        {format_value(data.elevation_m, 'm')}")
    print()
    print("Temperature:")
    print(f"  Current:        {format_value(data.air_temp_c, '°C')}")
    print(f"  1hr Max:        {format_value(data.max_temp_1hr_c, '°C')}")
    print(f"  1hr Min:        {format_value(data.min_temp_1hr_c, '°C')}")
    print(f"  Dew Point:      {format_value(data.dew_point_c, '°C')}")
    print()
    print("Wind:")
    print(f"  Speed:          {format_value(data.wind_speed_kmh, 'km/h')}")
    print(f"  Gust (1hr):     {format_value(data.wind_gust_kmh, 'km/h')}")
    print(f"  Direction:      {format_value(data.wind_dir, '°')}")
    print()
    print("Atmosphere:")
    print(f"  Humidity:       {format_value(data.rel_humidity_pct, '%')}")
    print(f"  Station:        {format_value(data.station_pressure_hpa, 'hPa')}")
    print(f"  Sea Level:      {format_value(data.sea_level_pressure_hpa, 'hPa')}")
    print()
    print("Precipitation:")
    print(f"  Last 1hr:       {format_value(data.precip_1hr_mm, 'mm')}")
    print(f"  Last 24hr:      {format_value(data.precip_24hr_mm, 'mm')}")
    print(f"  Snow Depth:     {format_value(data.snow_depth_cm, 'cm')}")


async def main() -> None:
    """Run demo fetching weather data from multiple sources."""
    # Example 1: Marine buoy - Halifax Harbour
    buoy_result = await fetch_buoy_data("44258")
    if buoy_result:
        print_buoy_data(buoy_result)

    print("\n" + "=" * 50)

    # Example 2: Land station - Osborne Head, Nova Scotia
    station_result = await fetch_land_station_data("AOS")
    if station_result:
        print_land_station_data(station_result)


if __name__ == "__main__":
    asyncio.run(main())
