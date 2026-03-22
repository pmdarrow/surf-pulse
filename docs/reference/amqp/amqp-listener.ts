#!/usr/bin/env npx vite-node
/**
 * REFERENCE ONLY — not currently in use. Kept here in case we revisit the
 * AMQP-based approach for ingesting Environment Canada data.
 *
 * AMQP Listener for Environment Canada Weather Data
 *
 * This script connects to Environment Canada's MSC Datamart AMQP service
 * to receive real-time notifications when new observation data is published.
 *
 * Documentation: https://eccc-msc.github.io/open-data/msc-datamart/amqp_en/
 *
 * Usage:
 *   npx vite-node scripts/amqp-listener.ts
 *   npx vite-node scripts/amqp-listener.ts --fetch  # Also fetch and parse XML
 *   npx vite-node scripts/amqp-listener.ts --all    # Listen to all SWOB stations
 *
 * Monitored stations (default):
 *   - 44258 (Halifax Harbour buoy)
 *   - 44150 (East Scotian Slope buoy)
 *   - 44137 (South Shore buoy)
 *   - 44139 (Banquereau buoy)
 *   - CAOS (Osborne Head land station)
 */

import amqp from "amqplib";
import { parseSwobXml, type SwobObservation } from "./amqp-swob-parser.js";

// AMQP Configuration
const AMQP_HOST = "dd.weather.gc.ca";
const AMQP_PORT = 5671; // SSL port
const AMQP_USER = "anonymous";
const AMQP_PASSWORD = "anonymous";
const AMQP_VHOST = "/";
const EXCHANGE = "xpublic";

// Monitored stations (same as scrape-observations.ts)
const MONITORED_BUOYS = ["44258", "44150", "44137", "44139"];
const MONITORED_LAND_STATIONS = ["CAOS"]; // TC ID with C prefix

// Convert 5-digit WMO ID to 7-digit extended format
// e.g., "44258" -> "4400258" (first 2 digits + "00" + remaining 3 digits)
function toExtendedWmoId(stationId: string): string {
  if (stationId.length === 5) {
    return stationId.slice(0, 2) + "00" + stationId.slice(2);
  }
  return stationId.padStart(7, "0");
}

// Build AMQP routing key patterns for our stations
// Based on Sarracenia config: topicPrefix=v02.post, subtopic=*.WXO-DD.observations.swob-ml.#
// The full routing key format is: v02.post.{timestamp}.WXO-DD.{path...}
// Path format: observations/swob-ml/marine/moored-buoys/YYYYMMDD/WMO_ID_7DIGIT/filename.xml
function buildRoutingKeys(allStations: boolean): string[] {
  if (allStations) {
    return [
      // Match all SWOB observations: v02.post.*.WXO-DD.observations.swob-ml.#
      "v02.post.*.WXO-DD.observations.swob-ml.#",
    ];
  }

  const keys: string[] = [];

  // Buoy routing keys - use wildcards for timestamp and date directory
  for (const buoyId of MONITORED_BUOYS) {
    const extendedId = toExtendedWmoId(buoyId);
    // v02.post.*.WXO-DD.observations.swob-ml.marine.moored-buoys.*.{WMO_ID_7DIGIT}.#
    keys.push(`v02.post.*.WXO-DD.observations.swob-ml.marine.moored-buoys.*.${extendedId}.#`);
  }

  // Land station routing keys
  // Path format: observations/swob-ml/YYYYMMDD/TC_ID/filename.xml
  // Also: observations/swob-ml/latest/TC_ID-AUTO-swob.xml
  for (const stationId of MONITORED_LAND_STATIONS) {
    // Date-based path: v02.post.*.WXO-DD.observations.swob-ml.YYYYMMDD.TC_ID.#
    keys.push(`v02.post.*.WXO-DD.observations.swob-ml.*.${stationId}.#`);
    // Latest path: v02.post.*.WXO-DD.observations.swob-ml.latest.TC_ID-AUTO-swob.xml
    keys.push(`v02.post.*.WXO-DD.observations.swob-ml.latest.${stationId}-AUTO-swob.xml`);
  }

  return keys;
}

// Format timestamp for logging
function formatTime(date: Date = new Date()): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

// Calculate latency from observation time to now
function calculateLatency(observationTime: Date): { latencyMs: number; latencyStr: string } {
  const latencyMs = Date.now() - observationTime.getTime();
  const latencySeconds = Math.round(latencyMs / 1000);
  const latencyMinutes = Math.floor(latencySeconds / 60);
  const remainingSeconds = latencySeconds % 60;

  let latencyStr: string;
  if (latencyMinutes > 0) {
    latencyStr = `${latencyMinutes}m ${remainingSeconds}s`;
  } else {
    latencyStr = `${latencySeconds}s`;
  }

  return { latencyMs, latencyStr };
}

// Parse AMQP message body to extract file URL
// Sarracenia v2 message format: timestamp baseurl relpath [newline separated fields...]
// Example: 20260126014047.123 https://dd1.weather.gc.ca/ 20260126/WXO-DD/observations/swob-ml/20260126/CWXG/...
function parseMessageBody(
  body: Buffer
): { url: string; timestamp?: Date; rawMessage?: string } | null {
  const content = body.toString("utf-8").trim();

  // Try to parse timestamp (first field, format: YYYYMMDDHHMMSS.sss)
  let timestamp: Date | undefined;
  const timestampMatch = content.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (timestampMatch) {
    const [, year, month, day, hour, minute, second] = timestampMatch;
    timestamp = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  }

  // Split by whitespace to get parts (timestamp, baseUrl, relPath)
  const parts = content.split(/\s+/);

  // Find base URL (starts with http)
  const baseUrl = parts.find((p) => p.startsWith("http"));
  if (!baseUrl) return { url: "", timestamp, rawMessage: content };

  // Find relative path - it's the part after the base URL
  // Format: "20260126/WXO-DD/observations/swob-ml/..." or starts with "/"
  const baseUrlIndex = parts.indexOf(baseUrl);
  const relPath =
    baseUrlIndex >= 0 && baseUrlIndex + 1 < parts.length ? parts[baseUrlIndex + 1] : undefined;

  // Combine base URL and relative path
  let url = baseUrl.replace(/\/$/, "");
  if (relPath) {
    // Ensure there's a / between base URL and relative path
    url = relPath.startsWith("/") ? url + relPath : url + "/" + relPath;
  }

  return { url, timestamp, rawMessage: content };
}

// Fetch and parse XML observation data
async function fetchObservation(url: string): Promise<SwobObservation | null> {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "surf-pulse-amqp-listener/1.0 (https://github.com/example/surf-pulse)",
      },
    });

    if (!response.ok) {
      console.error(`  [fetch] HTTP ${response.status}: ${response.statusText}`);
      return null;
    }

    const xmlText = await response.text();
    return parseSwobXml(xmlText);
  } catch (error) {
    console.error(`  [fetch] Error:`, error);
    return null;
  }
}

// Format observation data for display
function formatObservation(obs: SwobObservation): string {
  const parts: string[] = [];

  if (obs.stationName) parts.push(`Station: ${obs.stationName}`);
  if (obs.observationTime) {
    const { latencyStr } = calculateLatency(obs.observationTime);
    parts.push(`Obs time: ${formatTime(obs.observationTime)} (${latencyStr} ago)`);
  }

  // Wind
  const windParts: string[] = [];
  if (obs.windSpeedKmh != null) windParts.push(`${obs.windSpeedKmh.toFixed(1)} km/h`);
  if (obs.windGustKmh != null) windParts.push(`gust ${obs.windGustKmh.toFixed(1)}`);
  if (obs.windDirDeg != null) windParts.push(`from ${obs.windDirDeg}°`);
  if (windParts.length > 0) parts.push(`Wind: ${windParts.join(", ")}`);

  // Waves (buoys)
  const waveParts: string[] = [];
  if (obs.sigWaveHeightM != null) waveParts.push(`${obs.sigWaveHeightM.toFixed(1)}m`);
  if (obs.peakWavePeriodS != null) waveParts.push(`${obs.peakWavePeriodS.toFixed(1)}s`);
  if (obs.waveDirDeg != null) waveParts.push(`from ${obs.waveDirDeg}°`);
  if (waveParts.length > 0) parts.push(`Waves: ${waveParts.join(", ")}`);

  // Temperature
  const tempParts: string[] = [];
  if (obs.airTempC != null) tempParts.push(`air ${obs.airTempC.toFixed(1)}°C`);
  if (obs.seaTempC != null) tempParts.push(`sea ${obs.seaTempC.toFixed(1)}°C`);
  if (tempParts.length > 0) parts.push(`Temp: ${tempParts.join(", ")}`);

  // Pressure
  if (obs.pressureHpa != null) parts.push(`Pressure: ${obs.pressureHpa.toFixed(1)} hPa`);

  return parts.join(" | ");
}

// Stats tracking
interface Stats {
  messagesReceived: number;
  messagesByStation: Map<string, number>;
  startTime: Date;
  lastMessageTime: Date | null;
  latencies: number[]; // Track latencies for average calculation
}

function printStats(stats: Stats): void {
  const runtime = Math.round((Date.now() - stats.startTime.getTime()) / 1000);
  const runtimeMinutes = Math.floor(runtime / 60);
  const runtimeSeconds = runtime % 60;

  console.log("\n--- Statistics ---");
  console.log(`Runtime: ${runtimeMinutes}m ${runtimeSeconds}s`);
  console.log(`Messages received: ${stats.messagesReceived}`);

  if (stats.latencies.length > 0) {
    const avgLatency = stats.latencies.reduce((a, b) => a + b, 0) / stats.latencies.length;
    const minLatency = Math.min(...stats.latencies);
    const maxLatency = Math.max(...stats.latencies);
    console.log(
      `Latency (obs→receive): avg ${Math.round(avgLatency / 1000)}s, min ${Math.round(minLatency / 1000)}s, max ${Math.round(maxLatency / 1000)}s`
    );
  }

  if (stats.messagesByStation.size > 0) {
    console.log("Messages by station:");
    for (const [station, count] of stats.messagesByStation.entries()) {
      console.log(`  ${station}: ${count}`);
    }
  }
  console.log("------------------\n");
}

// Main listener
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const fetchData = args.includes("--fetch");
  const allStations = args.includes("--all");
  const debugMode = args.includes("--debug");

  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log("║  Environment Canada AMQP Real-Time Observation Listener    ║");
  console.log("╚════════════════════════════════════════════════════════════╝");
  console.log();
  console.log(`Mode: ${allStations ? "All SWOB stations" : "Monitored stations only"}`);
  console.log(`Fetch XML: ${fetchData ? "Yes" : "No (notifications only)"}`);
  console.log(`Debug: ${debugMode ? "Yes" : "No"}`);
  console.log();

  if (!allStations) {
    console.log("Monitored buoys:", MONITORED_BUOYS.join(", "));
    console.log("Monitored land stations:", MONITORED_LAND_STATIONS.join(", "));
    console.log();
  }

  const routingKeys = buildRoutingKeys(allStations);
  console.log("Routing keys:");
  for (const key of routingKeys) {
    console.log(`  ${key}`);
  }
  console.log();

  // Stats
  const stats: Stats = {
    messagesReceived: 0,
    messagesByStation: new Map(),
    startTime: new Date(),
    lastMessageTime: null,
    latencies: [],
  };

  // Handle Ctrl+C gracefully
  process.on("SIGINT", () => {
    printStats(stats);
    process.exit(0);
  });

  // Print stats every 5 minutes
  setInterval(
    () => {
      if (stats.messagesReceived > 0) {
        printStats(stats);
      }
    },
    5 * 60 * 1000
  );

  console.log(`[${formatTime()}] Connecting to amqps://${AMQP_HOST}:${AMQP_PORT}...`);

  try {
    // Connect with SSL/TLS
    const connection = await amqp.connect({
      protocol: "amqps",
      hostname: AMQP_HOST,
      port: AMQP_PORT,
      username: AMQP_USER,
      password: AMQP_PASSWORD,
      vhost: AMQP_VHOST,
    });

    console.log(`[${formatTime()}] Connected!`);

    connection.on("error", (err) => {
      console.error(`[${formatTime()}] Connection error:`, err.message);
    });

    connection.on("close", () => {
      console.log(`[${formatTime()}] Connection closed`);
      printStats(stats);
      process.exit(0);
    });

    const channel = await connection.createChannel();
    console.log(`[${formatTime()}] Channel created`);

    // Create exclusive queue (auto-delete when we disconnect)
    // Following best practices: use identifiable queue name
    const queueName = `q_anonymous.surfpulse.listener.${process.pid}`;
    const queue = await channel.assertQueue(queueName, {
      exclusive: true,
      autoDelete: true,
      durable: false,
      arguments: {
        "x-expires": 300000, // Queue expires after 5 minutes of inactivity
      },
    });

    console.log(`[${formatTime()}] Queue created: ${queue.queue}`);

    // Bind to routing keys
    for (const routingKey of routingKeys) {
      await channel.bindQueue(queue.queue, EXCHANGE, routingKey);
      console.log(`[${formatTime()}] Bound to: ${routingKey}`);
    }

    console.log();
    console.log("═".repeat(60));
    console.log(`[${formatTime()}] Listening for messages... (Ctrl+C to quit)`);
    console.log("═".repeat(60));
    console.log();

    // Consume messages
    await channel.consume(
      queue.queue,
      async (msg) => {
        if (!msg) return;

        const receiveTime = new Date();
        stats.messagesReceived++;
        stats.lastMessageTime = receiveTime;

        const routingKey = msg.fields.routingKey;

        // Parse message body for URL (needed for station ID extraction from "latest" messages)
        const parsed = parseMessageBody(msg.content);

        // Extract station ID from routing key or URL
        // Format: v02.post.{timestamp}.WXO-DD.observations.swob-ml.marine.moored-buoys.YYYYMMDD.WMO_ID.filename
        // Or: v02.post.{timestamp}.WXO-DD.observations.swob-ml.YYYYMMDD.TC_ID.filename
        // Or: v02.post.{timestamp}.WXO-DD.observations.swob-ml.latest (filename only in URL!)
        const keyParts = routingKey.split(".");
        let stationId = "unknown";

        if (routingKey.includes("marine.moored-buoys")) {
          // Buoy: ...moored-buoys.YYYYMMDD.WMO_ID.filename
          const wmoIdIndex = keyParts.indexOf("moored-buoys") + 2;
          if (wmoIdIndex < keyParts.length) {
            stationId = `buoy:${keyParts[wmoIdIndex]}`;
          }
        } else if (routingKey.includes("swob-ml.latest") || routingKey.endsWith(".latest")) {
          // Latest messages: routing key ends at "latest", station is in URL filename
          // URL: .../latest/CWKO-AUTO-minute-swob.xml or .../latest/CWKO-AUTO-swob.xml
          if (parsed?.url) {
            const urlMatch = parsed.url.match(/\/([A-Z]{3,5})-AUTO-(?:minute-)?swob\.xml$/i);
            if (urlMatch) {
              stationId = `land:${urlMatch[1]}`;
            }
          }
        } else if (routingKey.includes("swob-ml")) {
          // Date-based land: ...swob-ml.YYYYMMDD.TC_ID.filename
          const swobIndex = keyParts.indexOf("swob-ml");
          if (swobIndex >= 0 && swobIndex + 2 < keyParts.length) {
            const possibleTcId = keyParts[swobIndex + 2];
            // TC IDs are typically 3-4 uppercase letters, possibly starting with C
            if (/^C?[A-Z]{2,4}$/i.test(possibleTcId)) {
              stationId = `land:${possibleTcId}`;
            }
          }
        }

        // Update per-station count
        stats.messagesByStation.set(stationId, (stats.messagesByStation.get(stationId) || 0) + 1);

        console.log(`[${formatTime(receiveTime)}] 📡 ${stationId}`);
        console.log(`  Routing key: ${routingKey}`);

        if (debugMode && parsed?.rawMessage) {
          console.log(`  Raw message:\n    ${parsed.rawMessage.split("\n").join("\n    ")}`);
        }

        if (parsed?.url) {
          console.log(`  URL: ${parsed.url}`);

          if (fetchData) {
            const obs = await fetchObservation(parsed.url);
            if (obs) {
              // Calculate and track latency
              if (obs.observationTime) {
                const { latencyMs, latencyStr } = calculateLatency(obs.observationTime);
                stats.latencies.push(latencyMs);
                console.log(`  ⏱️  Latency: ${latencyStr}`);
              }
              console.log(`  📊 ${formatObservation(obs)}`);
            }
          }
        }

        console.log();

        // Acknowledge the message
        channel.ack(msg);
      },
      { noAck: false }
    );
  } catch (error) {
    console.error(`[${formatTime()}] Failed to connect:`, error);
    process.exit(1);
  }
}

main();
