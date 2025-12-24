"""Tests for Environment Canada scraper."""

from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from respx import MockRouter

from scrapers.base import ObservationData
from scrapers.environment_canada import (
    fetch_buoy_data,
    fetch_land_station_data,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture
def buoy_xml() -> bytes:
    """Load buoy XML fixture."""
    return (FIXTURES_DIR / "environment_canada_buoy_44258.xml").read_bytes()


@pytest.fixture
def land_station_xml() -> bytes:
    """Load land station XML fixture."""
    return (FIXTURES_DIR / "environment_canada_land_station_aos.xml").read_bytes()


@pytest.fixture
def buoy_directory_html() -> str:
    """Mock directory listing HTML for buoy data."""
    return """
    <html>
    <body>
    <a href="2025-12-23-2205-4400258-AUTO-swob.xml">2025-12-23-2205-4400258-AUTO-swob.xml</a>
    </body>
    </html>
    """


class TestFetchBuoyData:
    """Tests for fetch_buoy_data function."""

    async def test_fetches_and_parses_buoy_data(
        self, respx_mock: MockRouter, buoy_xml: bytes, buoy_directory_html: str
    ) -> None:
        """Test successful fetch and parse of buoy data."""
        # Mock directory listing response
        respx_mock.get(url__regex=r".*/moored-buoys/\d+/4400258/$").mock(
            return_value=httpx.Response(200, text=buoy_directory_html)
        )

        # Mock XML response
        respx_mock.get(url__regex=r".*4400258-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=buoy_xml)
        )

        result = await fetch_buoy_data("44258")

        assert result is not None
        assert isinstance(result, ObservationData)
        assert result.station_id == "44258"
        assert result.source == "environment_canada"
        assert result.station_name == "HALIFAX HARBOUR"
        assert result.timestamp == datetime(2025, 12, 23, 22, 5, 0, tzinfo=UTC)
        assert result.latitude == 44.502
        assert result.longitude == -63.403
        assert result.wind_speed_kmh == 21.6
        assert result.wind_gust_kmh == 26.6
        assert result.wind_dir_deg == 342
        assert result.sig_wave_height_m == 0.6
        assert result.sig_wave_period_s == 5.6
        assert result.max_wave_height_m == 1.0
        assert result.peak_wave_period_s == 9.1
        assert result.wave_dir_deg == 202
        assert result.air_temp_c == -5.9
        assert result.sea_temp_c == 4.5
        assert result.pressure_hpa == 1022.8

    async def test_converts_5_digit_station_id_to_7_digit(
        self, respx_mock: MockRouter, buoy_xml: bytes, buoy_directory_html: str
    ) -> None:
        """Test that 5-digit station IDs are converted to 7-digit format."""
        # Mock directory listing - capture the URL pattern
        dir_route = respx_mock.get(url__regex=r".*/moored-buoys/\d+/(\d+)/$").mock(
            return_value=httpx.Response(200, text=buoy_directory_html)
        )

        # Mock XML response
        respx_mock.get(url__regex=r".*4400258-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=buoy_xml)
        )

        await fetch_buoy_data("44258")

        # Check the first call URL contains the 7-digit format
        assert dir_route.called
        first_call_url = str(dir_route.calls[0].request.url)
        assert "4400258" in first_call_url

    async def test_returns_none_when_no_observations_found(
        self, respx_mock: MockRouter
    ) -> None:
        """Test returns None when directory listing has no XML files."""
        respx_mock.get(url__regex=r".*/moored-buoys/\d+/4400258/$").mock(
            return_value=httpx.Response(200, text="<html><body>No files</body></html>")
        )

        result = await fetch_buoy_data("44258")

        assert result is None

    async def test_returns_none_on_404_error(self, respx_mock: MockRouter) -> None:
        """Test returns None when station not found (404)."""
        respx_mock.get(url__regex=r".*/moored-buoys/.*").mock(
            return_value=httpx.Response(404)
        )

        result = await fetch_buoy_data("99999")

        assert result is None

    async def test_returns_none_on_request_exception(
        self, respx_mock: MockRouter
    ) -> None:
        """Test returns None on network errors."""
        respx_mock.get(url__regex=r".*/moored-buoys/.*").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await fetch_buoy_data("44258")

        assert result is None


class TestFetchLandStationData:
    """Tests for fetch_land_station_data function."""

    async def test_fetches_and_parses_land_station_data(
        self, respx_mock: MockRouter, land_station_xml: bytes
    ) -> None:
        """Test successful fetch and parse of land station data."""
        respx_mock.get(url__regex=r".*/latest/CAOS-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=land_station_xml)
        )

        result = await fetch_land_station_data("AOS")

        assert result is not None
        assert isinstance(result, ObservationData)
        assert result.station_id == "CAOS"
        assert result.source == "environment_canada"
        assert result.station_name == "OSBORNE HEAD"
        assert result.timestamp == datetime(2025, 12, 23, 23, 0, 0, tzinfo=UTC)
        assert result.latitude == 44.612771
        assert result.longitude == -63.4225
        assert result.elevation_m == 31.639
        assert result.air_temp_c == -8.7
        assert result.max_temp_1hr_c == -8.4
        assert result.min_temp_1hr_c == -9.2
        assert result.dew_point_c == -15.1
        assert result.humidity_pct == 60.0
        assert result.wind_speed_kmh == 10.2
        assert result.wind_gust_kmh == 14.1
        assert result.wind_dir_deg == 325
        assert result.pressure_hpa == 1023.0
        assert result.precip_1hr_mm is None
        assert result.precip_24hr_mm is None
        assert result.snow_depth_cm is None

    async def test_adds_c_prefix_to_station_id(
        self, respx_mock: MockRouter, land_station_xml: bytes
    ) -> None:
        """Test that C prefix is added to station IDs without it."""
        route = respx_mock.get(url__regex=r".*/latest/CAOS-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=land_station_xml)
        )

        result = await fetch_land_station_data("AOS")

        assert result is not None
        assert result.station_id == "CAOS"
        assert route.called
        call_url = str(route.calls[0].request.url)
        assert "CAOS" in call_url

    async def test_preserves_c_prefix_if_present(
        self, respx_mock: MockRouter, land_station_xml: bytes
    ) -> None:
        """Test that existing C prefix is preserved."""
        respx_mock.get(url__regex=r".*/latest/CAOS-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=land_station_xml)
        )

        result = await fetch_land_station_data("CAOS")

        assert result is not None
        assert result.station_id == "CAOS"

    async def test_returns_none_on_404_error(self, respx_mock: MockRouter) -> None:
        """Test returns None when station not found (404)."""
        respx_mock.get(url__regex=r".*/latest/.*-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(404)
        )

        result = await fetch_land_station_data("INVALID")

        assert result is None

    async def test_returns_none_on_request_exception(
        self, respx_mock: MockRouter
    ) -> None:
        """Test returns None on network errors."""
        respx_mock.get(url__regex=r".*/latest/.*-AUTO-swob\.xml$").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await fetch_land_station_data("AOS")

        assert result is None

    async def test_returns_none_on_xml_parse_error(
        self, respx_mock: MockRouter
    ) -> None:
        """Test returns None when XML parsing fails."""
        respx_mock.get(url__regex=r".*/latest/CAOS-AUTO-swob\.xml$").mock(
            return_value=httpx.Response(200, content=b"<invalid xml")
        )

        result = await fetch_land_station_data("AOS")

        assert result is None
