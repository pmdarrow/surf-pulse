#!/usr/bin/env npx tsx

/**
 * Draw the home-screen icons from public/favicon.svg, as full squares with no rounded corners.
 *
 * iOS and Android round icons themselves. An icon with its own rounded, transparent corners
 * shows whatever is behind it in those corners, which iOS paints white while the app opens
 * and closes over its light launch screen.
 *
 * Usage:
 *   npx tsx scripts/generate-icons.ts
 */

import { readFileSync } from "node:fs";
import sharp from "sharp";

const ICONS = [
  { file: "public/apple-touch-icon.png", size: 180 },
  { file: "public/icon-192.png", size: 192 },
  { file: "public/icon-512.png", size: 512 },
];

// The favicon keeps its rounded corners; the icons fill the whole square.
const svg = readFileSync("public/favicon.svg", "utf-8").replace(/\s+rx="[^"]*"/, "");

async function main() {
  for (const { file, size } of ICONS) {
    await sharp(Buffer.from(svg), { density: (72 * size) / 32 })
      .resize(size, size)
      .flatten({ background: "#0f172a" })
      .png({ compressionLevel: 9 })
      .toFile(file);
    console.log(`Wrote ${file}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
