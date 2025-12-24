"""Tests for LunaOcean scraper."""

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from respx import MockRouter

from scrapers.base import ObservationData
from scrapers.luna_ocean import (
    BuoyInfo,
    fetch_buoy_data,
    list_buoys,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture
def poi_json() -> dict:
    """Load POI JSON fixture."""
    return json.loads((FIXTURES_DIR / "luna_ocean_poi.json").read_text())


@pytest.fixture
def timeseries_json() -> list:
    """Load timeseries JSON fixture."""
    return json.loads((FIXTURES_DIR / "luna_ocean_timeseries.json").read_text())


@pytest.fixture
def empty_json() -> list:
    """Load empty response JSON fixture."""
    return json.loads((FIXTURES_DIR / "luna_ocean_empty.json").read_text())


class TestFetchBuoyData:
    """Tests for fetch_buoy_data function."""

    async def test_fetches_and_parses_data(
        self, respx_mock: MockRouter, poi_json: dict, timeseries_json: list
    ) -> None:
        """Test successful fetch and parse of buoy data."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(200, json=poi_json)
        )
        respx_mock.post(url__regex=r".*/api/timeseries/waveBuoy").mock(
            return_value=httpx.Response(200, json=timeseries_json)
        )

        result = await fetch_buoy_data("SPOT-31011C")

        assert result is not None
        assert isinstance(result, ObservationData)
        assert result.station_id == "SPOT-31011C"
        assert result.source == "luna_ocean"
        assert result.station_name == "Wine Harbour Buoy"
        assert result.latitude == 44.9891983
        assert result.longitude == -61.7655133
        # Timestamp: 1766559684000 ms -> 2025-12-24T01:41:24 UTC
        assert result.timestamp == datetime(2025, 12, 24, 1, 41, 24, tzinfo=UTC)
        # Wave height converted from feet to meters (1.936 * 0.3048)
        assert result.sig_wave_height_m == 0.59
        assert result.peak_wave_period_s == 9.3
        assert result.mean_wave_period_s == 4.8
        assert result.wave_dir_deg == 219  # Truncated from 219.531
        # Wind speed converted from knots to km/h (7.76 * 1.852)
        assert result.wind_speed_kmh == 14.37
        assert result.wind_dir_deg == 302
        assert result.sea_temp_c == 4.48

    async def test_returns_none_when_buoy_not_found(
        self, respx_mock: MockRouter, poi_json: dict
    ) -> None:
        """Test returns None when buoy ID not found in POI data."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(200, json=poi_json)
        )

        result = await fetch_buoy_data("SPOT-INVALID")

        assert result is None

    async def test_returns_none_when_no_timeseries_data(
        self, respx_mock: MockRouter, poi_json: dict, empty_json: list
    ) -> None:
        """Test returns None when timeseries response is empty."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(200, json=poi_json)
        )
        respx_mock.post(url__regex=r".*/api/timeseries/waveBuoy").mock(
            return_value=httpx.Response(200, json=empty_json)
        )

        result = await fetch_buoy_data("SPOT-31011C")

        assert result is None

    async def test_returns_none_on_poi_error(self, respx_mock: MockRouter) -> None:
        """Test returns None when POI endpoint fails."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(500)
        )

        result = await fetch_buoy_data("SPOT-31011C")

        assert result is None

    async def test_returns_none_on_timeseries_error(
        self, respx_mock: MockRouter, poi_json: dict
    ) -> None:
        """Test returns None when timeseries endpoint fails."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(200, json=poi_json)
        )
        respx_mock.post(url__regex=r".*/api/timeseries/waveBuoy").mock(
            return_value=httpx.Response(500)
        )

        result = await fetch_buoy_data("SPOT-31011C")

        assert result is None

    async def test_returns_none_on_network_error(self, respx_mock: MockRouter) -> None:
        """Test returns None on network errors."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await fetch_buoy_data("SPOT-31011C")

        assert result is None


class TestListBuoys:
    """Tests for list_buoys function."""

    async def test_lists_spotter_buoys(
        self, respx_mock: MockRouter, poi_json: dict
    ) -> None:
        """Test that only spotterBuoy entries are returned."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(200, json=poi_json)
        )

        result = await list_buoys()

        assert len(result) == 2
        assert all(isinstance(b, BuoyInfo) for b in result)

        # Check Cross Island Buoy
        cross_island = next(b for b in result if b.buoy_id == "SPOT-1285")
        assert cross_island.location_name == "Cross Island Buoy"
        assert cross_island.latitude == 44.2986
        assert cross_island.longitude == -64.1264
        assert cross_island.is_active is True

        # Check Wine Harbour Buoy
        wine_harbour = next(b for b in result if b.buoy_id == "SPOT-31011C")
        assert wine_harbour.location_name == "Wine Harbour Buoy"
        assert wine_harbour.latitude == 44.9891983
        assert wine_harbour.longitude == -61.7655133

    async def test_returns_empty_list_on_error(self, respx_mock: MockRouter) -> None:
        """Test returns empty list on network errors."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await list_buoys()

        assert result == []

    async def test_returns_empty_list_on_404(self, respx_mock: MockRouter) -> None:
        """Test returns empty list when endpoint not found."""
        respx_mock.get(url__regex=r".*/api/poi/.*").mock(
            return_value=httpx.Response(404)
        )

        result = await list_buoys()

        assert result == []
