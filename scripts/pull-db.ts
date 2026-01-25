#!/usr/bin/env npx tsx

/**
 * Pull production D1 database data to local development.
 *
 * Usage:
 *   npx tsx scripts/pull-db.ts
 */

import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

const DB_NAME = "surf-pulse-db";
const EXPORT_PATH = ".wrangler/prod-data.sql";

function run(command: string, options?: { silent?: boolean }): void {
  execSync(command, {
    stdio: options?.silent ? "pipe" : "inherit",
    encoding: "utf-8",
  });
}

async function main() {
  try {
    // Warm up wrangler auth - triggers token refresh if needed
    console.log("🔑 Checking wrangler auth...");
    try {
      run("npx wrangler whoami", { silent: true });
    } catch {
      // Ignore auth check failures, wrangler will prompt if needed
    }

    console.log("📥 Exporting data from production...");
    run(`npx wrangler d1 export ${DB_NAME} --remote --no-schema --output=${EXPORT_PATH}`);

    console.log("🔧 Applying migrations to local database...");
    run(`npx wrangler d1 migrations apply ${DB_NAME} --local`);

    console.log("🗑️  Clearing local tables...");
    run(
      `npx wrangler d1 execute ${DB_NAME} --local --command="DELETE FROM observations; DELETE FROM stations; DELETE FROM d1_migrations;"`
    );

    console.log("📤 Importing production data to local...");
    run(`npx wrangler d1 execute ${DB_NAME} --local --file=${EXPORT_PATH}`);

    console.log("🧹 Cleaning up...");
    rmSync(EXPORT_PATH);

    console.log("✅ Done! Local database now has production data.");
  } catch (err) {
    console.error("Error:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

main();
