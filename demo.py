"""Demo script for testing scrapers during development."""

import asyncio

from scrapers.base import ObservationData
from scrapers.environment_canada import fetch_buoy_data, fetch_land_station_data
from scrapers.luna_ocean import fetch_buoy_data as fetch_luna_ocean_data
from scrapers.smart_atlantic import fetch_station_data


def format_value(value: float | int | None, unit: str, precision: int = 1) -> str:
    """Format a value with unit, handling None values."""
    if value is None:
        return "N/A"
    if isinstance(value, float):
        return f"{value:.{precision}f} {unit}"
    return f"{value} {unit}"


def format_timestamp(data: ObservationData) -> str:
    """Format timestamp in a friendly way, converted to local timezone."""
    if data.timestamp is None:
        return "N/A"
    local_time = data.timestamp.astimezone()
    return local_time.strftime("%b %d, %Y %I:%M %p %Z")


def print_observation(data: ObservationData) -> None:
    """Print formatted observation data from any source."""
    print(f"\n{'=' * 60}")
    print(f"Station:   {data.station_name} ({data.station_id})")
    print(f"Source:    {data.source}")
    print(f"Time:      {format_timestamp(data)}")
    print(f"Location:  {data.latitude}°N, {data.longitude}°W")

    if data.elevation_m is not None:
        print(f"Elevation: {format_value(data.elevation_m, 'm')}")

    # Wind
    if any([data.wind_speed_kmh, data.wind_gust_kmh, data.wind_dir_deg]):
        print()
        print("Wind:")
        print(f"  Speed:      {format_value(data.wind_speed_kmh, 'km/h')}")
        if data.wind_gust_kmh is not None:
            print(f"  Gust:       {format_value(data.wind_gust_kmh, 'km/h')}")
        print(f"  Direction:  {format_value(data.wind_dir_deg, '°')}")
        if data.wind_chill_c is not None:
            print(f"  Wind Chill: {format_value(data.wind_chill_c, '°C')}")

    # Waves
    if any([data.sig_wave_height_m, data.peak_wave_period_s, data.wave_dir_deg]):
        print()
        print("Waves:")
        print(f"  Sig. Height:  {format_value(data.sig_wave_height_m, 'm')}")
        if data.max_wave_height_m is not None:
            print(f"  Max Height:   {format_value(data.max_wave_height_m, 'm')}")
        if data.sig_wave_period_s is not None:
            print(f"  Sig. Period:  {format_value(data.sig_wave_period_s, 's')}")
        if data.peak_wave_period_s is not None:
            print(f"  Peak Period:  {format_value(data.peak_wave_period_s, 's')}")
        if data.mean_wave_period_s is not None:
            print(f"  Mean Period:  {format_value(data.mean_wave_period_s, 's')}")
        print(f"  Direction:    {format_value(data.wave_dir_deg, '°')}")
        if data.wave_spread_deg is not None:
            print(f"  Spread:       {format_value(data.wave_spread_deg, '°')}")

    # Temperature
    if any([data.air_temp_c, data.sea_temp_c]):
        print()
        print("Temperature:")
        if data.air_temp_c is not None:
            print(f"  Air:       {format_value(data.air_temp_c, '°C')}")
        if data.sea_temp_c is not None:
            print(f"  Sea:       {format_value(data.sea_temp_c, '°C')}")
        if data.dew_point_c is not None:
            print(f"  Dew Point: {format_value(data.dew_point_c, '°C')}")
        if data.max_temp_1hr_c is not None:
            print(f"  1hr Max:   {format_value(data.max_temp_1hr_c, '°C')}")
        if data.min_temp_1hr_c is not None:
            print(f"  1hr Min:   {format_value(data.min_temp_1hr_c, '°C')}")
        if data.humidex_c is not None:
            print(f"  Humidex:   {format_value(data.humidex_c, '°C')}")

    # Atmosphere
    if any([data.pressure_hpa, data.humidity_pct]):
        print()
        print("Atmosphere:")
        if data.pressure_hpa is not None:
            print(f"  Pressure:  {format_value(data.pressure_hpa, 'hPa')}")
        if data.humidity_pct is not None:
            print(f"  Humidity:  {format_value(data.humidity_pct, '%')}")

    # Precipitation (land stations)
    if any([data.precip_1hr_mm, data.precip_24hr_mm, data.snow_depth_cm]):
        print()
        print("Precipitation:")
        print(f"  Last 1hr:   {format_value(data.precip_1hr_mm, 'mm')}")
        print(f"  Last 24hr:  {format_value(data.precip_24hr_mm, 'mm')}")
        print(f"  Snow Depth: {format_value(data.snow_depth_cm, 'cm')}")

    # Ocean currents/tide
    if any([data.current_speed_ms, data.tide_height_m]):
        print()
        print("Ocean:")
        if data.current_speed_ms is not None:
            print(f"  Current Speed: {format_value(data.current_speed_ms, 'm/s')}")
        if data.current_dir_deg is not None:
            print(f"  Current Dir:   {format_value(data.current_dir_deg, '°')}")
        if data.tide_height_m is not None:
            print(f"  Tide Height:   {format_value(data.tide_height_m, 'm')}")


async def main() -> None:
    """Run demo fetching weather data from multiple sources."""
    # Example 1: Marine buoy - Halifax Harbour (Environment Canada)
    result = await fetch_buoy_data("44258")
    if result:
        print_observation(result)

    # Example 2: Land station - Osborne Head, Nova Scotia (Environment Canada)
    result = await fetch_land_station_data("AOS")
    if result:
        print_observation(result)

    # Example 3: SmartAtlantic Halifax Pier 9C
    result = await fetch_station_data("SMA_halifax_pier9c")
    if result:
        print_observation(result)

    # Example 4: LunaOcean Spotter Buoy - Wine Harbour
    result = await fetch_luna_ocean_data("SPOT-31011C")
    if result:
        print_observation(result)


if __name__ == "__main__":
    asyncio.run(main())
