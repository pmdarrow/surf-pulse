/**
 * Demo script for testing scrapers during development.
 *
 * Run with: npx tsx lib/scrapers/demo.ts
 */

import type { ObservationData, StationInfo } from "./base";
import {
  fetchBuoyData,
  fetchLandStationData,
  listBuoys,
  listLandStations,
} from "./environment-canada";
import {
  fetchBuoyData as fetchLunaOceanData,
  listStations as listLunaOceanStations,
} from "./luna-ocean";
import { fetchBuoyData as fetchNdbcBuoyData } from "./ndbc";
import { fetchStationData, listStations as listSmartAtlanticStations } from "./smart-atlantic";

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

function printStation(station: StationInfo): void {
  const location =
    station.latitude !== undefined && station.longitude !== undefined
      ? `${station.latitude.toFixed(3)}°N, ${station.longitude.toFixed(3)}°W`
      : "N/A";
  const active = station.isActive ? "✓" : "✗";
  console.log(
    `  [${active}] ${station.stationId.padEnd(20)} ${(station.stationName ?? "").padEnd(35)} ${location}`
  );
}

function printObservation(data: ObservationData, station?: StationInfo): void {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Station:   ${station?.stationName ?? "Unknown"} (${data.stationId})`);
  console.log(`Source:    ${data.source}`);
  console.log(`Time:      ${formatTimestamp(data)}`);
  if (station?.latitude !== undefined && station?.longitude !== undefined) {
    console.log(`Location:  ${station.latitude}°N, ${station.longitude}°W`);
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

async function demoStationListing(): Promise<void> {
  console.log("=".repeat(60));
  console.log("STATION LISTING DEMO");
  console.log("=".repeat(60));

  // Environment Canada Buoys
  console.log("\n📡 Environment Canada - Marine Buoys:");
  const ecBuoys = await listBuoys();
  console.log(`   Found ${ecBuoys.length} buoys`);
  ecBuoys.slice(0, 5).forEach(printStation);
  if (ecBuoys.length > 5) console.log(`   ... and ${ecBuoys.length - 5} more`);

  // Environment Canada Land Stations
  console.log("\n🏔️  Environment Canada - Land Stations:");
  const ecLand = await listLandStations();
  console.log(`   Found ${ecLand.length} stations`);
  ecLand.slice(0, 5).forEach(printStation);
  if (ecLand.length > 5) console.log(`   ... and ${ecLand.length - 5} more`);

  // Smart Atlantic
  console.log("\n🌊 Smart Atlantic - Stations:");
  const saStations = await listSmartAtlanticStations();
  console.log(`   Found ${saStations.length} stations`);
  saStations.slice(0, 5).forEach(printStation);
  if (saStations.length > 5) console.log(`   ... and ${saStations.length - 5} more`);

  // Luna Ocean
  console.log("\n🔵 Luna Ocean - Spotter Buoys:");
  const loStations = await listLunaOceanStations();
  console.log(`   Found ${loStations.length} buoys`);
  loStations.forEach(printStation);
}

async function demoObservations(): Promise<void> {
  console.log("\n" + "=".repeat(60));
  console.log("OBSERVATION DEMO");
  console.log("=".repeat(60));

  // Get station lists first to have metadata
  const [ecBuoys, ecLand, saStations, loStations] = await Promise.all([
    listBuoys(),
    listLandStations(),
    listSmartAtlanticStations(),
    listLunaOceanStations(),
  ]);

  // Example 1: Marine buoy - Halifax Harbour (Environment Canada)
  const halifaxBuoy = ecBuoys.find((s) => s.stationId === "44258");
  const buoy = await fetchBuoyData("44258");
  if (buoy) {
    printObservation(buoy, halifaxBuoy);
  } else {
    console.log("\nFailed to fetch Halifax Harbour buoy data");
  }

  // Example 2: Land station - Osborne Head, Nova Scotia (Environment Canada)
  const osborneHead = ecLand.find((s) => s.stationId === "CAOS");
  const land = await fetchLandStationData("AOS");
  if (land) {
    printObservation(land, osborneHead);
  } else {
    console.log("\nFailed to fetch Osborne Head station data");
  }

  // Example 3: SmartAtlantic Halifax (returns multiple observations, show the latest)
  const saHalifax = saStations.find((s) => s.stationId === "SMA_halifax");
  const smartObs = await fetchStationData("SMA_halifax");
  if (smartObs && smartObs.length > 0) {
    console.log(`\nSmartAtlantic returned ${smartObs.length} recent observations, showing latest:`);
    printObservation(smartObs[smartObs.length - 1], saHalifax);
  } else {
    console.log("\nFailed to fetch SmartAtlantic Halifax data");
  }

  // Example 4: LunaOcean Spotter Buoy - Wine Harbour
  const wineHarbour = loStations.find((s) => s.stationId === "SPOT-31011C");
  const lunaObs = await fetchLunaOceanData("SPOT-31011C");
  if (lunaObs) {
    printObservation(lunaObs[0], wineHarbour);
  } else {
    console.log("\nFailed to fetch Luna Ocean Wine Harbour data");
  }

  // Example 5: NDBC Buoy - Georges Bank
  const georgesBank: StationInfo = {
    stationId: "44011",
    source: "ndbc",
    stationName: "Georges Bank - 170 NM East of Hyannis, MA",
    stationType: "buoy",
    latitude: 41.111,
    longitude: -66.618,
    isActive: true,
  };
  const ndbc = await fetchNdbcBuoyData("44011");
  if (ndbc) {
    printObservation(ndbc, georgesBank);
  } else {
    console.log("\nFailed to fetch NDBC Georges Bank data");
  }
}

async function main(): Promise<void> {
  console.log("Surf Pulse - Scraper Demo\n");

  await demoStationListing();
  await demoObservations();
}

main().catch(console.error);
