import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectAvailableFields } from "@/jobs/detect-available-fields";
import { detectReportingInterval } from "@/jobs/detect-reporting-interval";
import { scrapeObservations } from "@/jobs/scrape-observations";
import { scrapeStations } from "@/jobs/scrape-stations";
import worker from "../jobs";

vi.mock("@/jobs/detect-available-fields", () => ({ detectAvailableFields: vi.fn() }));
vi.mock("@/jobs/detect-reporting-interval", () => ({ detectReportingInterval: vi.fn() }));
vi.mock("@/jobs/scrape-observations", () => ({ scrapeObservations: vi.fn() }));
vi.mock("@/jobs/scrape-stations", () => ({ scrapeStations: vi.fn() }));

const env = { DB: {} as D1Database };
const authenticated = { access: { aud: "jobs" } } as ExecutionContext;
const anonymous = {} as ExecutionContext;
const jobs = [
  ["/api/scrape-observations", scrapeObservations],
  ["/api/scrape-stations", scrapeStations],
  ["/api/detect-reporting-interval", detectReportingInterval],
  ["/api/detect-available-fields", detectAvailableFields],
] as const;

function request(path: string, method: string, ctx: ExecutionContext, headers?: HeadersInit) {
  return worker.fetch(new Request("https://jobs.example" + path, { method, headers }), env, ctx);
}

beforeEach(() => vi.clearAllMocks());

describe("manual jobs", () => {
  it.each(jobs)("requires Access and POST for %s", async (path, run) => {
    const denied = await request(path, "POST", anonymous, {
      "Cf-Access-Authenticated-User-Email": "owner@example.com",
    });
    expect(denied.status).toBe(403);
    const get = await request(path, "GET", authenticated);
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST");
    const crossSite = await request(path, "POST", authenticated, {
      Origin: "https://other.example",
    });
    expect(crossSite.status).toBe(403);
    expect(run).not.toHaveBeenCalled();

    const post = await request(path, "POST", authenticated);
    expect(post.status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });

  it("protects the read-only debug endpoint", async () => {
    const path = "/api/debug/station";
    expect((await request(path, "GET", anonymous)).status).toBe(403);
    const post = await request(path, "POST", authenticated);
    expect(post.status).toBe(405);
    expect(post.headers.get("Allow")).toBe("GET");
    expect((await request(path, "GET", authenticated)).status).toBe(400);
  });

  it("keeps exception details out of the response", async () => {
    vi.mocked(scrapeStations).mockRejectedValueOnce(new Error("private failure details"));
    const response = await request("/api/scrape-stations", "POST", authenticated);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "Internal server error" });
  });
});

it("runs scheduled jobs without an HTTP identity", async () => {
  vi.mocked(scrapeObservations).mockResolvedValueOnce({
    scraped: 0,
    stored: 0,
    duplicates: 0,
    stationIds: [],
    failed: [],
    skippedNoTimestamp: [],
  });
  vi.mocked(detectReportingInterval).mockResolvedValueOnce({
    analyzed: 0,
    updated: 0,
    skipped: 0,
    details: [],
  });
  await worker.scheduled({ cron: "*/10 * * * *" } as ScheduledController, env);
  await worker.scheduled({ cron: "17 */12 * * *" } as ScheduledController, env);
  expect(scrapeObservations).toHaveBeenCalledOnce();
  expect(detectReportingInterval).toHaveBeenCalledOnce();
});
