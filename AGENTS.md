# Working on Surf Pulse

People use Surf Pulse on their phones to decide when and where to surf. They need to
see what a station actually measured, when it reported and how conditions are changing.
Keep those details easy to compare, even on a small screen or a slow connection.

## Start locally

- Use Node.js 24 or 22.22+ on the 22.x line. Follow [Run locally](README.md#run-locally)
  for setup. Both Workers share local D1. No production credentials are needed.
- If the map looks empty, load station metadata before observations. Migrations alone
  leave most stations without coordinates. Local cron jobs don't run automatically.
- For history work, [import a week of readings](README.md#try-a-past-date) for one
  station. Avoid `npm run db:pull` for routine setup. It replaces the local database contents.
- Keep development and tests local. Deployments, production jobs and remote database
  changes require explicit authorization.

## Preserve what stations report

Provider parsing lives in [lib/scrapers](lib/scrapers). [Jobs](app/jobs) write observations
to D1 through [Drizzle](db/schema.ts). The [app Worker](workers/app.ts) reads D1 through
React Router loaders. Keep scraping and scheduled work in the [jobs Worker](workers/jobs.ts).

- **Keep the original observation time.** `timestamp` is when the reading was taken.
  `scrapedAt` records when we fetched it. Store timestamps in UTC and convert for display.
- **Zero is a reading.** Preserve calm winds, zero wave heights and 0° bearings. Use
  nullish checks. Skip observations with no timestamp or no measurements.
- **Wind and waves can arrive separately.** A 10:10 wind report must leave the 10:00
  wave report visible with its own time. Never copy old wave fields into the newer row.
  Keep the separate lookups in [station-snapshot.ts](app/lib/station-snapshot.ts).
- **Keep period measurements distinct.** The [map](app/lib/station-map.ts) prefers
  significant period, then peak, mean and maximum from the same report. Charts choose
  consistent series across readings. Follow the [period tests](app/components/station-map/__tests__/period-fields.test.ts)
  so a line never silently switches between measurements.
- **Distinguish an absent field, a missed report and a stale station.** A wind-only
  report can be valid. Use [missedReportTimes](app/lib/missed-reports.ts) for gaps.
  It accounts for fixed and drifting schedules and allows time for late reports.
  The scraper's ten-minute interval says nothing about when a buoy is due to report.
- Keep stored measurements in the units named by the schema. Apply the visitor's
  unit and time preferences when [formatting](app/lib/formatting.ts) readings.

## Change station coverage safely

- Start with [stations.ts](app/lib/stations.ts). `TRACKED_STATIONS` drives the map and
  live observation imports. The metadata catalogue is larger. Keep paused stations
  out of live imports and retain their history.
- Prefer the operator's feed when it provides earlier or more complete readings.
  Check timestamps, available fields and quality flags against the existing feed.
  Keep the display name, provider credit and station link accurate.
- When a provider changes, preserve old favourites and links to the station, map and
  history API. See the [NDBC to NERACOOS examples](app/lib/__tests__/moved-stations.test.ts).
- Keep [archive imports](docs/historical-data-import.md) safe to repeat. An overlapping
  import must preserve readings already stored. Check for gaps in older source data.
- For schema changes, run `npm run db:makemigrations`, review the generated SQL and
  apply it locally with `npm run db:applymigrations`.

## Keep the interface consistent

- Design for phones first and check wider screens. Save vertical space by simplifying
  controls and labels. Keep useful readings available on narrow screens.
- Reuse [shared UI components](app/components/ui) and [theme tokens](app/app.css).
  Keep the light aqua theme, readable map markers and consistent controls. Waves are
  blue, period is pink and wind is lavender. Temperature tiles are neutral, favourites
  are gold and missed reports use amber. Keep legends consistent with line styles.
- Keep [station, view and date URLs](app/lib/urls.ts) shareable. Preserve favourites,
  units, time format and the last chart or table choice across visits.
- Past days follow the visitor's time zone. Summaries use readings around local noon
  and charts open centred on noon. Use [view-date.ts](app/lib/view-date.ts) for day
  boundaries and test daylight saving transitions.
- For an open-ended redesign, compare a few options with real data before settling on
  one. Remove temporary theme pickers, debug overlays and experimental switches afterward.

## Keep navigation and gestures smooth

- Aim for 60–120 fps on supported displays. Reproduce slow gestures with populated
  charts and tables. Use a recording or performance trace to identify the expensive work.
  Avoid rebuilding chart paths or rendering the whole page on every pointer move.
- Keep the first station readings in the server-rendered page. Reuse recent data on
  back navigation and keep the map mounted when switching tabs. Follow the existing
  [refresh rules](app/lib/fresh-data.ts) for live pages, foregrounding and reconnects.
- Bound D1 queries for current conditions by time, including the join back to the
  observations table. A full history scan here has caused map loads to time out.
- Keep charts on a common time axis. Loading older readings must preserve the user's
  position and swipe momentum. Keep gaps visible, column widths stable and table
  headers aligned. Switching chart and table views should reuse loaded readings.
- When selecting a station, [pan only enough](app/components/station-map/selection-pan.ts)
  to uncover it. Let the expanded sheet's content scroll naturally. At the top, a
  downward drag can move the sheet. Carry release velocity into the settling animation.
- Keep custom [pull-to-refresh](app/components/PullToRefresh.tsx) in the installed app
  on My stations and station pages. Leave map drags and browser refresh gestures alone.

## Verify and contribute

- Add regression tests near the affected code. Use [provider fixtures](lib/scrapers/__tests__/fixtures)
  for parsing changes. Cover partial reports, valid zeroes, late data and gaps as relevant.
- For UI changes, try a buoy with waves and wind, a wind-only station and a station
  with missing readings. Check both the map card and the standalone station page.
- For mobile layout or gesture work, check iOS Safari, Android Chrome and their installed
  apps where available. Exercise back swipes, fast scrolling, tab changes and safe areas.
  Note which environments you tested and any you couldn't verify.
- Preserve Cloudflare Access on all jobs HTTP routes, POST and origin checks for writes,
  and generic error responses. Cron runs independently. See [jobs tests](workers/__tests__/jobs.test.ts).
- Run `npm run format:check`, `npm run lint:check`, `npm run typecheck` and `npm test`
  before opening a PR. For a focused run, use `npm test -- app/lib/__tests__/station-map.test.ts`.
- Check `git status` before committing. The [pre-commit hook](.husky/pre-commit) formats,
  fixes lint issues and stages **all tracked changes**. Keep unrelated work out of commits.
- Contributors work on a branch and open a PR against `master`. Use a concise, plain-language
  title. [The code owner](.github/CODEOWNERS) must approve the final changes. New changes
  dismiss stale approvals.
