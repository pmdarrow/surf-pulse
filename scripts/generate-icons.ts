#!/usr/bin/env npx tsx

/**
 * Draw the home-screen icons from public/favicon.svg, as full squares with no rounded corners.
 *
 * iOS and Android round icons themselves. An icon with its own rounded, transparent corners
 * shows whatever is behind it in those corners, which iOS paints white while the app opens
 * and closes over its light launch screen.
 *
 * Android also gets "maskable" icons. It crops every app icon to the phone's own shape and
 * shows only about the middle two-thirds of it, so in these the wave is drawn smaller while
 * the background still fills the square. Without them Android shrinks the icon onto a white
 * circle.
 *
 * Usage:
 *   npx tsx scripts/generate-icons.ts
 */

import { readFileSync } from "node:fs";
import sharp from "sharp";

// The favicon keeps its rounded corners; the icons fill the whole square.
const svg = readFileSync("public/favicon.svg", "utf-8").replace(/\s+rx="[^"]*"/, "");

// The wave spans 75% of the icon. Android shows about the middle two-thirds, so at
// two-thirds size the wave spans about as much of what shows as it does on iOS.
const maskableSvg = svg
  .replace(/(<path)/, '<g transform="translate(16 16) scale(0.667) translate(-16 -16)">$1')
  .replace(/(<\/svg>)/, "</g>$1");

const ICONS = [
  { file: "public/apple-touch-icon.png", size: 180, svg },
  { file: "public/icon-192.png", size: 192, svg },
  { file: "public/icon-512.png", size: 512, svg },
  { file: "public/icon-maskable-192.png", size: 192, svg: maskableSvg },
  { file: "public/icon-maskable-512.png", size: 512, svg: maskableSvg },
];

async function main() {
  for (const { file, size, svg } of ICONS) {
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
