export const HISTORY_PAGE_MS = 4 * 24 * 60 * 60 * 1000;

export type HistoryRange = { start: string; end: string };

export function historyRangeAt(time: number, initialStart: number, oldest: number) {
  if (
    ![time, initialStart, oldest].every(Number.isFinite) ||
    oldest >= initialStart ||
    time >= initialStart
  ) {
    return null;
  }
  const page = Math.ceil((initialStart - Math.max(oldest, time)) / HISTORY_PAGE_MS) - 1;
  const end = initialStart - page * HISTORY_PAGE_MS;
  return {
    start: new Date(Math.max(oldest, end - HISTORY_PAGE_MS)).toISOString(),
    end: new Date(end).toISOString(),
  };
}
