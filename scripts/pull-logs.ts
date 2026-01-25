#!/usr/bin/env npx tsx

/**
 * Pull logs from Cloudflare Workers observability telemetry API.
 *
 * Usage:
 *   npx tsx scripts/pull-logs.ts -w surf-pulse -f "1 hour ago"
 *   npx tsx scripts/pull-logs.ts -w surf-pulse-jobs -f "2025-01-24T10:00:00Z" -t "2025-01-24T12:00:00Z"
 *
 * Credentials are read from 1Password ("Cloudflare API Credentials" in Personal vault).
 */

import { execSync } from "node:child_process";
import { program } from "commander";

const OP_ITEM = "op://Personal/Cloudflare API Credentials";
const OP_ACCOUNT = "my.1password.com";

// ============================================================================
// Types
// ============================================================================

interface TelemetryEvent {
  timestamp: number;
  source?: {
    message?: string;
  };
  $metadata?: {
    id?: string;
    message?: string;
    level?: string;
    service?: string;
    origin?: string;
    error?: string;
  };
  $workers?: {
    eventType?: string;
    scriptName?: string;
    outcome?: string;
    event?: Record<string, unknown>;
  };
}

interface TelemetryQueryResponse {
  success: boolean;
  errors: Array<{ message: string }>;
  result: {
    events?: {
      count: number;
      events: TelemetryEvent[];
    };
  };
}

// ============================================================================
// Time Parsing
// ============================================================================

function parseTime(input: string): number {
  // Relative time: "1 hour ago", "30 minutes ago"
  const match = input.match(/^(\d+)\s*(second|minute|hour|day|week)s?\s*ago$/i);
  if (match) {
    const amount = parseInt(match[1], 10);
    const unit = match[2].toLowerCase();
    const ms: Record<string, number> = {
      second: 1000,
      minute: 60_000,
      hour: 3_600_000,
      day: 86_400_000,
      week: 604_800_000,
    };
    return Date.now() - amount * ms[unit];
  }

  // ISO date or other parseable format
  const parsed = Date.parse(input);
  if (!isNaN(parsed)) return parsed;

  throw new Error(`Invalid time format: "${input}"`);
}

// ============================================================================
// 1Password Auth
// ============================================================================

function opRead(field: string): string {
  return execSync(`op read "${OP_ITEM}/${field}" --account ${OP_ACCOUNT}`, {
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

function getAccountId(): string {
  return process.env.CLOUDFLARE_ACCOUNT_ID || opRead("account_id");
}

function getApiToken(): string {
  return process.env.CLOUDFLARE_API_TOKEN || opRead("credential");
}

async function queryTelemetry(
  accountId: string,
  workerName: string,
  from: number,
  to: number,
  limit: number
): Promise<TelemetryEvent[]> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/observability/telemetry/query`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getApiToken()}`,
    },
    body: JSON.stringify({
      queryId: "",
      timeframe: { from, to },
      view: "events",
      limit,
      parameters: {
        datasets: ["cloudflare-workers"],
        filters: [
          {
            key: "$workers.scriptName",
            operation: "eq",
            type: "string",
            value: workerName,
          },
        ],
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`API error (${response.status}): ${await response.text()}`);
  }

  const data = (await response.json()) as TelemetryQueryResponse;
  if (!data.success) {
    throw new Error(`API error: ${data.errors.map((e) => e.message).join(", ")}`);
  }

  return data.result.events?.events || [];
}

// ============================================================================
// Output Formatting
// ============================================================================

function formatEvent(event: TelemetryEvent): string {
  const ts = new Date(event.timestamp).toISOString();
  const level = (event.$metadata?.level || "log").toUpperCase().padEnd(5);
  const parts = [`[${ts}]`, `[${level}]`];

  if (event.$workers?.eventType) parts.push(`[${event.$workers.eventType}]`);
  if (event.$workers?.outcome) parts.push(`[${event.$workers.outcome}]`);

  // Get message from source or $metadata
  const message = event.source?.message || event.$metadata?.message;
  if (message) parts.push(message);

  if (event.$metadata?.error) parts.push(`ERROR: ${event.$metadata.error}`);

  return parts.join(" ");
}

// ============================================================================
// CLI
// ============================================================================

const WORKERS = ["surf-pulse", "surf-pulse-jobs"] as const;

program
  .name("pull-logs")
  .description("Pull logs from Cloudflare Workers observability")
  .requiredOption("-w, --worker <name>", `Worker name (${WORKERS.join(" | ")})`)
  .requiredOption("-f, --from <time>", 'Start time (ISO date or relative, e.g. "1 hour ago")')
  .option("-t, --to <time>", "End time (default: now)")
  .option("-l, --limit <number>", "Max events to return", "100")
  .option("-j, --json", "Output raw JSON")
  .action(async (opts) => {
    // Validate worker name
    if (!WORKERS.includes(opts.worker)) {
      console.error(`Error: worker must be one of: ${WORKERS.join(", ")}`);
      process.exit(1);
    }

    const accountId = getAccountId();

    const from = parseTime(opts.from);
    const to = opts.to ? parseTime(opts.to) : Date.now();
    const limit = parseInt(opts.limit, 10);

    console.error(`Querying ${opts.worker}...`);
    console.error(`  From:  ${new Date(from).toISOString()}`);
    console.error(`  To:    ${new Date(to).toISOString()}`);
    console.error(`  Limit: ${limit}\n`);

    try {
      const events = await queryTelemetry(accountId, opts.worker, from, to, limit);
      console.error(`Found ${events.length} events\n`);

      if (events.length === 0) {
        console.log("No events found.");
        return;
      }

      // Output chronologically (oldest first)
      const sorted = [...events].reverse();

      if (opts.json) {
        console.log(JSON.stringify(sorted, null, 2));
      } else {
        sorted.forEach((e) => console.log(formatEvent(e)));
      }
    } catch (err) {
      console.error("Error:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

program.parse();
