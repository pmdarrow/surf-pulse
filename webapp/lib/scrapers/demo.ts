/**
 * Demo script for testing scrapers during development.
 *
 * Run with: npx tsx lib/scrapers/demo.ts
 */

import type { ObservationData } from "./base";
import { fetchBuoyData, fetchLandStationData } from "./environment-canada";
import { fetchBuoyData as fetchLunaOceanData } from "./luna-ocean";
import { fetchStationData } from "./smart-atlantic";

// Cardinal directions for 16-point compass
const CARDINAL_DIRECTIONS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

function kmhToKnots(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round((val / 1.852) * 10) / 10 : undefined;
}

function mToFeet(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round((val / 0.3048) * 10) / 10 : undefined;
}

function degToCardinal(degrees: number | undefined): string | undefined {
  if (degrees === undefined) return undefined;
  // Normalize to 0-360
  degrees = degrees % 360;
  // Each sector is 22.5 degrees, offset by 11.25 to center on each direction
  const index = Math.floor((degrees + 11.25) / 22.5) % 16;
  return CARDINAL_DIRECTIONS[index];
}

function formatValue(value: number | undefined, unit: string, precision = 1): string {
  if (value === undefined) return "N/A";
  return `${value.toFixed(precision)} ${unit}`;
}

function formatTimestamp(data: ObservationData): string {
  if (!data.timestamp) return "N/A";
  return data.timestamp.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function printObservation(data: ObservationData): void {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Station:   ${data.stationName} (${data.stationId})`);
  console.log(`Source:    ${data.source}`);
  console.log(`Time:      ${formatTimestamp(data)}`);
  console.log(`Location:  ${data.latitude}°N, ${data.longitude}°W`);

  if (data.elevationM !== undefined) {
    console.log(`Elevation: ${formatValue(mToFeet(data.elevationM), "ft")}`);
  }

  // Wind
  if (
    data.windSpeedKmh !== undefined ||
    data.windGustKmh !== undefined ||
    data.windDirDeg !== undefined
  ) {
    console.log();
    console.log("Wind:");
    console.log(`  Speed:      ${formatValue(kmhToKnots(data.windSpeedKmh), "kts")}`);
    if (data.windGustKmh !== undefined) {
      console.log(`  Gust:       ${formatValue(kmhToKnots(data.windGustKmh), "kts")}`);
    }
    const windCardinal = degToCardinal(data.windDirDeg);
    if (windCardinal && data.windDirDeg !== undefined) {
      console.log(`  Direction:  ${windCardinal} (${data.windDirDeg}°)`);
    } else {
      console.log("  Direction:  N/A");
    }
    if (data.windChillC !== undefined) {
      console.log(`  Wind Chill: ${formatValue(data.windChillC, "°C")}`);
    }
  }

  // Waves
  if (
    data.sigWaveHeightM !== undefined ||
    data.peakWavePeriodS !== undefined ||
    data.waveDirDeg !== undefined
  ) {
    console.log();
    console.log("Waves:");
    console.log(`  Sig. Height:  ${formatValue(mToFeet(data.sigWaveHeightM), "ft")}`);
    if (data.maxWaveHeightM !== undefined) {
      console.log(`  Max Height:   ${formatValue(mToFeet(data.maxWaveHeightM), "ft")}`);
    }
    if (data.sigWavePeriodS !== undefined) {
      console.log(`  Sig. Period:  ${formatValue(data.sigWavePeriodS, "s")}`);
    }
    if (data.peakWavePeriodS !== undefined) {
      console.log(`  Peak Period:  ${formatValue(data.peakWavePeriodS, "s")}`);
    }
    if (data.meanWavePeriodS !== undefined) {
      console.log(`  Mean Period:  ${formatValue(data.meanWavePeriodS, "s")}`);
    }
    const waveCardinal = degToCardinal(data.waveDirDeg);
    if (waveCardinal && data.waveDirDeg !== undefined) {
      console.log(`  Direction:    ${waveCardinal} (${data.waveDirDeg}°)`);
    } else {
      console.log("  Direction:    N/A");
    }
    if (data.waveSpreadDeg !== undefined) {
      console.log(`  Spread:       ${formatValue(data.waveSpreadDeg, "°")}`);
    }
  }

  // Temperature
  if (data.airTempC !== undefined || data.seaTempC !== undefined) {
    console.log();
    console.log("Temperature:");
    if (data.airTempC !== undefined) {
      console.log(`  Air:       ${formatValue(data.airTempC, "°C")}`);
    }
    if (data.seaTempC !== undefined) {
      console.log(`  Sea:       ${formatValue(data.seaTempC, "°C")}`);
    }
    if (data.dewPointC !== undefined) {
      console.log(`  Dew Point: ${formatValue(data.dewPointC, "°C")}`);
    }
    if (data.maxTemp1hrC !== undefined) {
      console.log(`  1hr Max:   ${formatValue(data.maxTemp1hrC, "°C")}`);
    }
    if (data.minTemp1hrC !== undefined) {
      console.log(`  1hr Min:   ${formatValue(data.minTemp1hrC, "°C")}`);
    }
    if (data.humidexC !== undefined) {
      console.log(`  Humidex:   ${formatValue(data.humidexC, "°C")}`);
    }
  }

  // Atmosphere
  if (data.pressureHpa !== undefined || data.humidityPct !== undefined) {
    console.log();
    console.log("Atmosphere:");
    if (data.pressureHpa !== undefined) {
      console.log(`  Pressure:  ${formatValue(data.pressureHpa, "hPa")}`);
    }
    if (data.humidityPct !== undefined) {
      console.log(`  Humidity:  ${formatValue(data.humidityPct, "%")}`);
    }
  }

  // Precipitation (land stations)
  if (
    data.precip1hrMm !== undefined ||
    data.precip24hrMm !== undefined ||
    data.snowDepthCm !== undefined
  ) {
    console.log();
    console.log("Precipitation:");
    console.log(`  Last 1hr:   ${formatValue(data.precip1hrMm, "mm")}`);
    console.log(`  Last 24hr:  ${formatValue(data.precip24hrMm, "mm")}`);
    console.log(`  Snow Depth: ${formatValue(data.snowDepthCm, "cm")}`);
  }

  // Ocean currents/tide
  if (data.currentSpeedMs !== undefined || data.tideHeightM !== undefined) {
    console.log();
    console.log("Ocean:");
    if (data.currentSpeedMs !== undefined) {
      console.log(`  Current Speed: ${formatValue(data.currentSpeedMs, "m/s")}`);
    }
    if (data.currentDirDeg !== undefined) {
      const currentCardinal = degToCardinal(data.currentDirDeg);
      if (currentCardinal) {
        console.log(`  Current Dir:   ${currentCardinal} (${data.currentDirDeg}°)`);
      } else {
        console.log("  Current Dir:   N/A");
      }
    }
    if (data.tideHeightM !== undefined) {
      console.log(`  Tide Height:   ${formatValue(mToFeet(data.tideHeightM), "ft")}`);
    }
  }
}

async function main(): Promise<void> {
  console.log("Fetching weather data from multiple sources...\n");

  // Example 1: Marine buoy - Halifax Harbour (Environment Canada)
  const buoy = await fetchBuoyData("44258");
  if (buoy) {
    printObservation(buoy);
  } else {
    console.log("\nFailed to fetch Halifax Harbour buoy data");
  }

  // Example 2: Land station - Osborne Head, Nova Scotia (Environment Canada)
  const land = await fetchLandStationData("AOS");
  if (land) {
    printObservation(land);
  } else {
    console.log("\nFailed to fetch Osborne Head station data");
  }

  // Example 3: SmartAtlantic Halifax
  const smart = await fetchStationData("SMA_halifax");
  if (smart) {
    printObservation(smart);
  } else {
    console.log("\nFailed to fetch SmartAtlantic Halifax data");
  }

  // Example 4: LunaOcean Spotter Buoy - Wine Harbour
  const luna = await fetchLunaOceanData("SPOT-31011C");
  if (luna) {
    printObservation(luna);
  } else {
    console.log("\nFailed to fetch Luna Ocean Wine Harbour data");
  }
}

main().catch(console.error);
