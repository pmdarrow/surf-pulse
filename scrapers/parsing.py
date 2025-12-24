"""Shared parsing utilities for all scrapers."""

from datetime import UTC, datetime

# Values treated as missing/null
MISSING_VALUES = {None, "MSNG", ""}


def parse_float(val: float | int | str | None) -> float | None:
    """Convert value to float, returning None for missing values."""
    if val in MISSING_VALUES:
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def parse_int(val: float | int | str | None) -> int | None:
    """Convert value to int, returning None for missing values."""
    if val in MISSING_VALUES:
        return None
    try:
        return int(float(val))  # Handle "330.0" -> 330
    except (ValueError, TypeError):
        return None


def parse_str(val: str | None) -> str | None:
    """Return string or None for missing values."""
    if val in MISSING_VALUES:
        return None
    return str(val)


def parse_timestamp(val: str | int | None) -> datetime | None:
    """Parse timestamp to UTC datetime.

    Handles:
    - ISO 8601 strings (e.g., "2025-12-23T23:53:01Z")
    - Unix timestamps in milliseconds
    """
    if val in MISSING_VALUES:
        return None
    try:
        if isinstance(val, int):
            return datetime.fromtimestamp(val / 1000, tz=UTC)
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None


# Unit conversions (rounded to 2 decimal places to match source data precision)


def knots_to_kmh(val: float | None) -> float | None:
    """Convert knots to km/h."""
    return round(val * 1.852, 2) if val is not None else None


def ms_to_kmh(val: float | None) -> float | None:
    """Convert m/s to km/h."""
    return round(val * 3.6, 2) if val is not None else None


def feet_to_m(val: float | None) -> float | None:
    """Convert feet to meters."""
    return round(val * 0.3048, 2) if val is not None else None


def mms_to_ms(val: float | None) -> float | None:
    """Convert mm/s to m/s."""
    return round(val / 1000, 2) if val is not None else None

