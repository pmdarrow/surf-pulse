import { useEffect, useState } from "react";
import { useFetchers, useNavigation, useRevalidator } from "react-router";
import { useQuietRefresh } from "@/lib/fresh-data";

/** Wait this long before showing the bar, so quick loads don't flash it. */
const SHOW_AFTER_MS = 150;
/** How often the bar creeps forward while it waits. */
const STEP_MS = 250;
/** How long the finished bar stays full before it fades out. */
const FINISH_MS = 200;
const FADE_MS = 300;

/**
 * A thin bar across the top of the screen while a screen's data loads.
 *
 * Moving between screens fetches data in the background instead of loading a new page,
 * so the browser shows no progress of its own. The bar can't know how far along a load
 * is, so it moves quickly at first and slows as it nears the end, then fills when done.
 * A refresh from pulling the page down shows its own spinner instead.
 */
export function LoadingBar() {
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const fetchers = useFetchers();
  // Pulling down to refresh has its own spinner.
  const quiet = useQuietRefresh();
  const busy =
    navigation.state !== "idle" ||
    (revalidator.state === "loading" && !quiet) ||
    fetchers.some((fetcher) => fetcher.state !== "idle");

  // null while hidden; otherwise how much of the bar is filled, from 0 to 1.
  const [progress, setProgress] = useState<number | null>(null);
  const [fading, setFading] = useState(false);

  // When loading stops, a bar that is showing fills up. When the next load starts before
  // it has faded, it starts over.
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (busy) {
      setFading(false);
      if (progress === 1) setProgress(0.1);
    } else if (progress !== null) {
      setProgress(1);
    }
  }

  useEffect(() => {
    if (busy) {
      let step: ReturnType<typeof setInterval> | undefined;
      const show = setTimeout(() => {
        setProgress((current) => current ?? 0.1);
        step = setInterval(() => {
          setProgress((current) => (current === null ? 0.1 : current + (0.9 - current) * 0.12));
        }, STEP_MS);
      }, SHOW_AFTER_MS);
      return () => {
        clearTimeout(show);
        clearInterval(step);
      };
    }
    // Done: let the full bar be seen, then fade it out and reset.
    const fade = setTimeout(() => setFading(true), FINISH_MS);
    const hide = setTimeout(() => {
      setProgress(null);
      setFading(false);
    }, FINISH_MS + FADE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(hide);
    };
  }, [busy]);

  if (progress === null) return null;
  // In the home-screen app the bar runs along the bottom of the status bar strip, where the
  // page starts, instead of floating inside the strip.
  return (
    <div
      role="progressbar"
      aria-label="Loading"
      className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top,0px),calc(var(--status-bar-strip,0px)-3px))] z-[100] h-[3px]"
      style={{ opacity: fading ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-out` }}
    >
      {/* Grows by its width rather than a transform: iOS gives a moving transform a layer of
          its own, and showing that layer as a swipe back finished flashed the screen white. */}
      <div
        className="h-full rounded-r-full bg-gradient-to-r from-[var(--brand-from)] to-[var(--brand-to)] shadow-[0_0_6px_var(--brand-from)]"
        style={{
          width: `${progress * 100}%`,
          transition: `width ${progress === 1 ? FINISH_MS : STEP_MS}ms ease-out`,
        }}
      />
    </div>
  );
}
