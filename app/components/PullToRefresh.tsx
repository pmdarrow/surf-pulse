import { useEffect, useState, useSyncExternalStore } from "react";
import { useRevalidator } from "react-router";
import { refreshReadings } from "@/lib/fresh-data";
import { cn } from "@/lib/utils";

// The numbers here were measured from Safari's own pull-to-refresh on an iPhone, in points.

/** How far the page has to come down for it to refresh, as soon as it gets there. */
export const PULL_THRESHOLD = 172;
/** Where the page waits while the readings load, leaving room for the spinner above it. */
const PULL_HOLD = 68;
/** How stiff the pull is: the page moves less the further it goes, as in Safari. */
const RUBBER_BAND = 0.68;
/** How quickly the page settles when let go: it covers most of the way in this long. */
const SETTLE_MS = 110;
/** The most one frame of settling moves the page on, so a stalled screen doesn't jump. */
const MAX_STEP_MS = 50;
/** The spinner stays at least this long, so a quick refresh still shows that it happened. */
const MIN_SPIN_MS = 500;
/** How far below the top of the page the spinner sits, and how big it is. */
const SPINNER_TOP = 15;
const SPINNER_SIZE = 30;
/** The spinner's spokes, clockwise from the top. */
const SPOKES = 8;
/** How far the page has come down as each spoke starts to appear: slowly, then quickly. */
const SPOKE_STARTS = [40, 71, 102, 110, 118, 124, 130, 136];
/** Each spoke fades in over this much of the pull. */
const SPOKE_FADE = 16;
/** The spokes darken from here until they are fully dark at `DARK_AT`. */
const DARK_FROM = 29;
const DARK_AT = 150;
/** Spinning, each spoke behind the one in front is lighter, like a tail. */
const SPIN_TAIL = [0.6, 0.48, 0.37, 0.29, 0.22, 0.16, 0.12, 0.09];

/**
 * How far the page comes down when the finger has moved `dy` pixels down a screen `height`
 * pixels tall. Like Safari's rubber band, it moves less the further it goes, and never as
 * far as the screen is tall.
 */
export function pullDistance(dy: number, height: number) {
  if (dy <= 0) return 0;
  return (1 - 1 / ((dy * RUBBER_BAND) / height + 1)) * height;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** How strongly spoke `index` shows when the page has come down `pull` pixels. */
export function spokeOpacity(index: number, pull: number) {
  const shown = clamp((pull - SPOKE_STARTS[index]) / SPOKE_FADE);
  return shown * clamp((pull - DARK_FROM) / (DARK_AT - DARK_FROM));
}

function subscribeDisplayMode(onChange: () => void) {
  const query = matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the app is running from the home screen rather than in a browser tab. */
function useInstalledApp() {
  return useSyncExternalStore(
    subscribeDisplayMode,
    () =>
      matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => false
  );
}

// Touches here belong to something else: dragging a card in edit mode, menus and dialogs.
const IGNORE = ".touch-none, [role='dialog'], [role='menu'], [data-radix-popper-content-wrapper]";

// What moves when the page is pulled: everything in the page but the bar fixed at the bottom.
const SHIFTED = "main > :not(.fixed)";

/**
 * Moves the page down by `pull` pixels. Each part is moved by itself, rather than through a value
 * every element of the page would inherit, which made the browser recheck the styles of every
 * chart and table cell on each frame. A transform on a part marked to change one (see `app.css`)
 * is moved as a whole, without the browser going through what's inside it again.
 */
function shiftPage(pull: number) {
  document.documentElement.classList.add("pull-shifted");
  for (const element of document.querySelectorAll<HTMLElement>(SHIFTED)) {
    element.style.transform = `translateY(${pull}px)`;
  }
}

function unshiftPage() {
  document.documentElement.classList.remove("pull-shifted");
  for (const element of document.querySelectorAll<HTMLElement>(SHIFTED)) {
    element.style.removeProperty("transform");
  }
}

type Phase = "idle" | "refreshing" | "done";

/**
 * Pulling down from the top of a page fetches its newest readings, without reloading it.
 * Made to look like Safari's: the page comes down under a spinner that stays below the
 * status bar, its spokes appearing one by one. Pulled far enough, it starts spinning, and
 * when let go the page waits a little way down until the readings are in. Then the spinner
 * shrinks away as the page goes back up.
 *
 * Only in the installed app: a browser tab has its own pull-to-refresh, which reloads the
 * whole page. The installed app turns the browser's off (see `app.css`), because Chrome on
 * Android keeps it in installed apps too, and iOS gives home-screen apps none. The page is
 * moved by hand rather than by the browser's bounce, so it can wait while the readings load,
 * and so Android, which has no bounce, moves the same way.
 */
export function PullToRefresh({ enabled }: { enabled: boolean }) {
  const installed = useInstalledApp();
  const { revalidate } = useRevalidator();
  const [pull, setPull] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const active = installed && enabled;

  useEffect(() => {
    if (!active) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let refreshing = false;
    let done = false;
    let offset = 0;
    let frame = 0;

    const show = (to: number) => {
      offset = to;
      setPull(to);
      if (to > 0) shiftPage(to);
      // Back at the top, the page drops what moved it, so nothing is left to get in the way.
      else unshiftPage();
    };

    // Eases the page to `to`, quickly at first and slowing as it gets there, as Safari does.
    const settle = (to: number, then?: () => void) => {
      cancelAnimationFrame(frame);
      let last = performance.now();
      const step = () => {
        // Timed by the clock rather than the frame's own timestamp, which can be from before
        // the settling started, and never more than a frame or so at once after a stall.
        const now = performance.now();
        const elapsed = Math.min(Math.max(now - last, 0), MAX_STEP_MS);
        last = now;
        const next = to + (offset - to) * Math.exp(-elapsed / SETTLE_MS);
        if (!Number.isFinite(next) || Math.abs(next - to) < 0.5) {
          show(to);
          then?.();
          return;
        }
        show(next);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };

    const finish = () => {
      done = false;
      setPhase("idle");
    };

    const refresh = () => {
      refreshing = true;
      setPhase("refreshing");
      const started = Date.now();
      // The spinner shows the refresh, so the loading bar stays out of it.
      void refreshReadings(revalidate, { quiet: true })
        .catch(() => {})
        .then(
          () => new Promise((resolve) => setTimeout(resolve, started + MIN_SPIN_MS - Date.now()))
        )
        .then(() => {
          refreshing = false;
          done = true;
          setPhase("done");
          // Still held, the page goes back up when the finger lets go.
          if (!pulling) settle(0, finish);
        });
    };

    const onStart = (event: TouchEvent) => {
      start = null;
      pulling = false;
      // While it refreshes or settles, the page is left alone.
      if (refreshing || done || offset > 0) return;
      if (event.touches.length !== 1 || window.scrollY > 0) return;
      if (event.target instanceof Element && event.target.closest(IGNORE)) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY };
    };

    const onMove = (event: TouchEvent) => {
      if (!start) return;
      if (event.touches.length !== 1) {
        start = null;
        if (pulling) onEnd();
        return;
      }
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!pulling) {
        // The first move decides: once the browser has started scrolling, it can't be
        // stopped. Sideways or upwards, the finger is scrolling or swiping, not pulling.
        if (dy <= 0 || Math.abs(dx) > dy) {
          start = null;
          return;
        }
        pulling = true;
      }
      // Instead of the browser's bounce, or Chrome's own pull-to-refresh.
      if (event.cancelable) event.preventDefault();
      cancelAnimationFrame(frame);
      show(pullDistance(dy, window.innerHeight));
      // Like Safari, it starts refreshing as soon as it is pulled far enough, not on letting go.
      if (!refreshing && !done && offset >= PULL_THRESHOLD && navigator.onLine) refresh();
    };

    const onEnd = () => {
      start = null;
      if (!pulling) return;
      pulling = false;
      if (refreshing) settle(Math.min(offset, PULL_HOLD));
      else settle(0, done ? finish : undefined);
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    // Not passive, so the pull can stop the browser's own bounce.
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
      cancelAnimationFrame(frame);
      unshiftPage();
    };
  }, [active, revalidate]);

  if (!active) return null;
  const spinning = phase !== "idle";
  return (
    // Stays below the status bar while the page moves under it. It is behind the page, as in
    // Safari: only the part above the page's top edge shows, so the page covers it going back.
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed left-1/2 z-[35] -translate-x-1/2 text-[#58585c]",
        // Done, it shrinks away as the page goes back up over it.
        phase === "done" && "scale-0 opacity-0 transition-[scale,opacity] duration-150 ease-in"
      )}
      style={{
        top: `calc(var(--status-bar-strip, 0px) + ${SPINNER_TOP}px)`,
        clipPath: `inset(-20px -20px ${Math.max(0, SPINNER_TOP + SPINNER_SIZE - pull)}px -20px)`,
      }}
    >
      {/* A small pop as it starts refreshing. */}
      <div className={cn(spinning && "animate-spoke-pop")}>
        <svg
          viewBox="0 0 30 30"
          width={SPINNER_SIZE}
          height={SPINNER_SIZE}
          className={cn(spinning && "animate-spoke-spin motion-reduce:animate-none")}
        >
          {Array.from({ length: SPOKES }, (_, i) => (
            <rect
              key={i}
              x="13.5"
              y="0.2"
              width="3"
              height="9.6"
              rx="1.5"
              fill="currentColor"
              transform={`rotate(${i * (360 / SPOKES)} 15 15)`}
              // Spinning, the tail forms gradually; pulled, the spokes follow the finger.
              className={cn(spinning && "transition-opacity duration-500")}
              style={{
                opacity: spinning ? SPIN_TAIL[(SPOKES - i) % SPOKES] : spokeOpacity(i, pull),
              }}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
