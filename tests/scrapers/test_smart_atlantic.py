"""Tests for SmartAtlantic scraper."""

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from respx import MockRouter

from scrapers.base import ObservationData
from scrapers.smart_atlantic import (
    fetch_station_data,
    list_datasets,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"


@pytest.fixture
def halifax_json() -> dict:
    """Load Halifax JSON fixture."""
    return json.loads((FIXTURES_DIR / "smart_atlantic_halifax.json").read_text())


@pytest.fixture
def empty_json() -> dict:
    """Load empty response JSON fixture."""
    return json.loads((FIXTURES_DIR / "smart_atlantic_empty.json").read_text())


@pytest.fixture
def datasets_json() -> dict:
    """Load datasets list JSON fixture."""
    return json.loads((FIXTURES_DIR / "smart_atlantic_datasets.json").read_text())


@pytest.fixture
def info_json() -> dict:
    """Load dataset info JSON fixture."""
    return json.loads((FIXTURES_DIR / "smart_atlantic_info.json").read_text())


class TestFetchStationData:
    """Tests for fetch_station_data function."""

    async def test_fetches_and_parses_data(
        self, respx_mock: MockRouter, halifax_json: dict, info_json: dict
    ) -> None:
        """Test successful fetch and parse of station data."""
        respx_mock.get(url__regex=r".*/info/SMA_halifax/index\.json").mock(
            return_value=httpx.Response(200, json=info_json)
        )
        respx_mock.get(url__regex=r".*/tabledap/SMA_halifax\.json.*").mock(
            return_value=httpx.Response(200, json=halifax_json)
        )

        result = await fetch_station_data("SMA_halifax")

        assert result is not None
        assert isinstance(result, ObservationData)
        assert result.station_id == "smb_halifax"
        assert result.source == "smart_atlantic"
        assert result.station_name == "Halifax Harbour Smart Buoy"
        assert result.timestamp == datetime(2025, 12, 23, 23, 53, 1, tzinfo=UTC)
        assert result.latitude == 44.556
        assert result.longitude == -63.544
        # Wind speed converted from m/s to km/h (8.5 * 3.6 = 30.6)
        assert result.wind_speed_kmh == 30.6
        # Wind gust converted from m/s to km/h (12.3 * 3.6 = 44.28)
        assert result.wind_gust_kmh == 44.28
        assert result.wind_dir_deg == 315
        assert result.air_temp_c == 2.1
        assert result.pressure_hpa == 1015.2
        assert result.sea_temp_c == 6.8
        assert result.sig_wave_height_m == 1.2
        assert result.max_wave_height_m == 1.8
        assert result.peak_wave_period_s == 8.5
        assert result.wave_dir_deg == 135
        assert result.wave_spread_deg == 45.0
        # Current speed converted from mm/s to m/s (250 / 1000 = 0.25)
        assert result.current_speed_ms == 0.25
        assert result.current_dir_deg == 180
        assert result.wind_chill_c == -2.5

    async def test_adds_sma_prefix_if_missing(
        self, respx_mock: MockRouter, halifax_json: dict, info_json: dict
    ) -> None:
        """Test that SMA_ prefix is added when not present."""
        respx_mock.get(url__regex=r".*/info/SMA_halifax/index\.json").mock(
            return_value=httpx.Response(200, json=info_json)
        )
        route = respx_mock.get(url__regex=r".*/tabledap/SMA_halifax\.json.*").mock(
            return_value=httpx.Response(200, json=halifax_json)
        )

        result = await fetch_station_data("halifax")

        assert result is not None
        assert result.station_id == "smb_halifax"
        assert route.called
        call_url = str(route.calls[0].request.url)
        assert "SMA_halifax" in call_url

    async def test_preserves_sma_prefix_if_present(
        self, respx_mock: MockRouter, halifax_json: dict, info_json: dict
    ) -> None:
        """Test that existing SMA_ prefix is preserved."""
        respx_mock.get(url__regex=r".*/info/SMA_halifax/index\.json").mock(
            return_value=httpx.Response(200, json=info_json)
        )
        respx_mock.get(url__regex=r".*/tabledap/SMA_halifax\.json.*").mock(
            return_value=httpx.Response(200, json=halifax_json)
        )

        result = await fetch_station_data("SMA_halifax")

        assert result is not None
        assert result.station_id == "smb_halifax"

    async def test_returns_none_when_no_data(
        self, respx_mock: MockRouter, empty_json: dict, info_json: dict
    ) -> None:
        """Test returns None when response has empty rows."""
        respx_mock.get(url__regex=r".*/info/SMA_halifax/index\.json").mock(
            return_value=httpx.Response(200, json=info_json)
        )
        respx_mock.get(url__regex=r".*/tabledap/SMA_halifax\.json.*").mock(
            return_value=httpx.Response(200, json=empty_json)
        )

        result = await fetch_station_data("SMA_halifax")

        assert result is None

    async def test_returns_none_on_404_error(
        self, respx_mock: MockRouter, info_json: dict
    ) -> None:
        """Test returns None when dataset not found (404)."""
        respx_mock.get(url__regex=r".*/info/SMA_invalid/index\.json").mock(
            return_value=httpx.Response(404)
        )

        result = await fetch_station_data("SMA_invalid")

        assert result is None

    async def test_returns_none_on_request_exception(
        self, respx_mock: MockRouter
    ) -> None:
        """Test returns None on network errors."""
        respx_mock.get(url__regex=r".*/info/SMA_halifax/index\.json").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await fetch_station_data("SMA_halifax")

        assert result is None


class TestListStationDatasets:
    """Tests for list_datasets function."""

    async def test_lists_sma_datasets(
        self, respx_mock: MockRouter, datasets_json: dict
    ) -> None:
        """Test that only SMA_ datasets are returned."""
        respx_mock.get(url__regex=r".*/tabledap/allDatasets\.json.*").mock(
            return_value=httpx.Response(200, json=datasets_json)
        )

        result = await list_datasets()

        assert result == ["SMA_halifax", "SMA_st_johns", "SMA_saint_john"]
        assert "allDatasets" not in result
        assert "other_dataset" not in result

    async def test_returns_empty_list_on_error(self, respx_mock: MockRouter) -> None:
        """Test returns empty list on network errors."""
        respx_mock.get(url__regex=r".*/tabledap/allDatasets\.json.*").mock(
            side_effect=httpx.ConnectError("Network error")
        )

        result = await list_datasets()

        assert result == []

    async def test_returns_empty_list_on_404(self, respx_mock: MockRouter) -> None:
        """Test returns empty list when endpoint not found."""
        respx_mock.get(url__regex=r".*/tabledap/allDatasets\.json.*").mock(
            return_value=httpx.Response(404)
        )

        result = await list_datasets()

        assert result == []
