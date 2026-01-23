#!/bin/bash
set -e

# Warm up wrangler auth - this triggers token refresh if needed
npx wrangler whoami > /dev/null 2>&1 || true

echo "📥 Exporting data from production..."
npx wrangler d1 export surf-pulse-db --remote --no-schema --output=.wrangler/prod-data.sql

echo "🔧 Applying migrations to local database..."
npx wrangler d1 migrations apply surf-pulse-db --local

echo "🗑️  Clearing local tables..."
npx wrangler d1 execute surf-pulse-db --local --command="DELETE FROM observations; DELETE FROM stations; DELETE FROM d1_migrations;"

echo "📤 Importing production data to local..."
npx wrangler d1 execute surf-pulse-db --local --file=.wrangler/prod-data.sql

echo "🧹 Cleaning up..."
rm .wrangler/prod-data.sql

echo "✅ Done! Local database now has production data."

