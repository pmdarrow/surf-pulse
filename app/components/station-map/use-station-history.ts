import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { HistoryRange } from "@/lib/station-history-range";
import { useRefreshCount } from "@/lib/fresh-data";
import { historyApiPath } from "@/lib/urls";
import type { StationHistory } from "@/routes/station-history";
import { traceHistory } from "./history-scroll-trace";

export function loadStationHistoryCharts() {
  return import("./StationHistoryCharts");
}

export type HistoryCharts = typeof import("./StationHistoryCharts").default;

/** The charts once their code has loaded on this page, so the next station has them at once. */
let loadedCharts: HistoryCharts | undefined;
const subscribeNever = () => () => {};

/**
 * The chart component, or undefined until its code has loaded. A page can pass the
 * component in when it bundles the charts itself. The charts measure their box, so
 * they are drawn only in the browser, after the page has started up.
 */
export function useHistoryCharts(provided?: HistoryCharts) {
  const started = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  );
  const [Charts, setCharts] = useState(() => provided ?? loadedCharts);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (Charts) return;
    let current = true;
    loadStationHistoryCharts().then(
      ({ default: loaded }) => {
        loadedCharts = loaded;
        if (current) setCharts(() => loaded);
      },
      () => {
        if (current) setFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, [Charts, attempt]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);
  return { Charts: started ? Charts : undefined, failed, retry };
}

/**
 * The history already loaded, plus the readings from a freshly fetched newest page. The
 * loaded page keeps its start, so the older pages fetched while scrolling back still
 * line up with it, and a reading in both takes the fresh values.
 */
export function withNewestReadings(current: StationHistory, fresh: StationHistory): StationHistory {
  const byTime = new Map(current.readings.map((reading) => [reading.timestamp, reading]));
  for (const reading of fresh.readings) {
    if (reading.timestamp >= current.start) byTime.set(reading.timestamp, reading);
  }
  const first = current.readings[0]?.timestamp;
  const last = current.readings.at(-1)?.timestamp;
  const newestFirst = first !== undefined && last !== undefined && first > last;
  const readings = [...byTime.values()].sort((a, b) =>
    newestFirst ? b.timestamp.localeCompare(a.timestamp) : a.timestamp.localeCompare(b.timestamp)
  );
  return { ...current, end: fresh.end > current.end ? fresh.end : current.end, readings };
}

async function fetchHistory(path: string, signal: AbortSignal): Promise<StationHistory> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Station history request failed: ${response.status}`);
  return response.json();
}

/**
 * A station's recent readings plus any older pages requested while scrolling
 * back. `until` loads the history that ends at a past time instead of now.
 * `initial` is that first page when the page brought it along, so it isn't
 * requested again.
 */
export function useStationHistory(
  station: { id: string; source: string; stationId: string },
  until?: string | null,
  initial?: StationHistory | null
) {
  // undefined while loading, null after a failed request.
  const [loaded, setLoaded] = useState<StationHistory | null | undefined>(initial ?? undefined);
  const startedWithPage = useRef(Boolean(initial));
  const [request, setRequest] = useState(0);
  const [olderPages, setOlderPages] = useState<StationHistory[]>([]);
  const [olderLoading, setOlderLoading] = useState(false);
  const [failedRanges, setFailedRanges] = useState<HistoryRange[]>([]);
  const olderRequests = useRef(new Map<string, AbortController>());
  const requestedRanges = useRef(new Set<string>());
  const historyPath = historyApiPath(station);
  const initialPath = until ? `${historyPath}?${new URLSearchParams({ until })}` : historyPath;

  // When the app refreshes its readings, the newest ones join the chart. A past day's
  // history ends where it ends, so it has nothing to add.
  const refreshes = useRefreshCount();
  const seenRefreshes = useRef(refreshes);
  useEffect(() => {
    if (refreshes === seenRefreshes.current) return;
    seenRefreshes.current = refreshes;
    if (until) return;
    const controller = new AbortController();
    fetchHistory(historyPath, controller.signal).then(
      (fresh) => {
        if (!controller.signal.aborted) {
          setLoaded((current) => (current ? withNewestReadings(current, fresh) : current));
        }
      },
      () => {}
    );
    return () => controller.abort();
  }, [refreshes, until, historyPath]);

  useEffect(() => {
    const controller = new AbortController();
    const requests = olderRequests.current;
    const requested = requestedRanges.current;
    async function load() {
      try {
        const data = await fetchHistory(initialPath, controller.signal);
        if (!controller.signal.aborted) {
          setOlderPages([]);
          setOlderLoading(false);
          setFailedRanges([]);
          setLoaded(data);
        }
      } catch {
        if (!controller.signal.aborted) setLoaded(null);
      }
    }
    // When the first page came with the page, only a retry asks for it again.
    if (request > 0 || !startedWithPage.current) void load();
    return () => {
      controller.abort();
      for (const request of requests.values()) request.abort();
      requests.clear();
      requested.clear();
    };
  }, [initialPath, request]);

  const loadOlder = useCallback(
    async (range: HistoryRange) => {
      const { start, end } = range;
      if (requestedRanges.current.has(start)) return;
      const controller = new AbortController();
      requestedRanges.current.add(start);
      olderRequests.current.set(start, controller);
      setOlderLoading(true);
      const started = performance.now();
      traceHistory("page.fetchStart", { station: station.id, start, end });
      try {
        const page = await fetchHistory(
          `${historyPath}?${new URLSearchParams(range)}`,
          controller.signal
        );
        if (controller.signal.aborted) return;
        traceHistory("page.fetchDone", {
          station: station.id,
          start,
          end,
          count: page.readings.length,
          elapsed: performance.now() - started,
        });
        setOlderPages((pages) => [...pages, page]);
      } catch {
        if (controller.signal.aborted) return;
        traceHistory("page.fetchError", {
          station: station.id,
          start,
          end,
          elapsed: performance.now() - started,
        });
        setFailedRanges((ranges) => [...ranges, range]);
      } finally {
        if (!controller.signal.aborted) {
          olderRequests.current.delete(start);
          setOlderLoading(olderRequests.current.size > 0);
        }
      }
    },
    [historyPath, station.id]
  );

  const retry = useCallback(() => {
    setLoaded(undefined);
    setRequest((value) => value + 1);
  }, []);

  const retryOlder = useCallback(
    (ranges: HistoryRange[]) => {
      setFailedRanges([]);
      for (const range of ranges) {
        requestedRanges.current.delete(range.start);
        void loadOlder(range);
      }
    },
    [loadOlder]
  );

  return { loaded, olderPages, olderLoading, failedRanges, loadOlder, retry, retryOlder };
}
