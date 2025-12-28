"""Base data classes for normalized weather/ocean observations."""

from dataclasses import dataclass
from datetime import datetime


@dataclass
class ObservationData:
    """Normalized observation data from any weather/ocean data source.

    All units are standardized:
    - Wind speed: km/h
    - Wave height: meters
    - Wave period: seconds
    - Temperature: Celsius
    - Pressure: hPa
    - Directions: degrees (0-360)
    """

    # Identity
    station_id: str
    source: str  # "environment_canada", "luna_ocean", "smart_atlantic"
    station_name: str | None = None

    # Location
    latitude: float | None = None
    longitude: float | None = None
    elevation_m: float | None = None

    # Time
    timestamp: datetime | None = None  # Always UTC

    # Wind (km/h)
    wind_speed_kmh: float | None = None
    wind_gust_kmh: float | None = None
    wind_dir_deg: int | None = None

    # Waves (meters, seconds)
    sig_wave_height_m: float | None = None
    max_wave_height_m: float | None = None
    sig_wave_period_s: float | None = None
    peak_wave_period_s: float | None = None
    mean_wave_period_s: float | None = None
    max_wave_period_s: float | None = None
    wave_dir_deg: int | None = None
    wave_spread_deg: float | None = None

    # Temperature (Celsius)
    air_temp_c: float | None = None
    sea_temp_c: float | None = None
    dew_point_c: float | None = None
    wind_chill_c: float | None = None
    humidex_c: float | None = None
    max_temp_1hr_c: float | None = None
    min_temp_1hr_c: float | None = None

    # Atmosphere
    humidity_pct: float | None = None
    pressure_hpa: float | None = None  # Sea level pressure preferred

    # Precipitation (land stations)
    precip_1hr_mm: float | None = None
    precip_24hr_mm: float | None = None
    snow_depth_cm: float | None = None

    # Ocean currents/tide
    current_speed_ms: float | None = None
    current_dir_deg: int | None = None
    tide_height_m: float | None = None
