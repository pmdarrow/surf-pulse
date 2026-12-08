#!/usr/bin/env npx tsx

/**
 * Draw the launch screens iOS shows while the home-screen app starts: the wave
 * mark in the middle of the app's background colour, one image per iPhone size.
 *
 * Usage:
 *   npx tsx scripts/generate-startup-images.ts
 */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { STARTUP_SCREENS, startupImagePath } from "../app/lib/startup-images";

// Match the page underneath, so the launch screen hands over without a flash.
const BACKGROUND = "#f8fafc"; // --background
const BRAND_FROM = "#4fdcec"; // --brand-from
const BRAND_TO = "#0a9fb4"; // --brand-to
const MARK_SIZE = 112; // CSS pixels

// The same wave as the in-app logo (BrandWave in app/components/AppChrome.tsx).
const mark = (size: number) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke-linecap="round">
  <defs>
    <linearGradient id="wave" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${BRAND_FROM}"/>
      <stop offset="100%" stop-color="${BRAND_TO}"/>
    </linearGradient>
  </defs>
  <path d="M4 18 Q8 12, 12 16 T20 14 T28 16" stroke="url(#wave)" stroke-width="3"/>
  <path d="M4 22 Q8 16, 12 20 T20 18 T28 20" stroke="url(#wave)" stroke-width="2.5" opacity="0.7"/>
</svg>`;

async function main() {
  for (const screen of STARTUP_SCREENS) {
    const width = screen.width * screen.ratio;
    const height = screen.height * screen.ratio;
    const markSize = MARK_SIZE * screen.ratio;
    const file = join("public", startupImagePath(screen));
    mkdirSync(dirname(file), { recursive: true });

    await sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
      .composite([
        {
          input: Buffer.from(mark(markSize)),
          left: Math.round((width - markSize) / 2),
          top: Math.round((height - markSize) / 2),
        },
      ])
      .png({ compressionLevel: 9, palette: true })
      .toFile(file);
    console.log(`Wrote ${file}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
