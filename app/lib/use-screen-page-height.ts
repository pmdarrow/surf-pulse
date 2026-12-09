import { useEffect, useLayoutEffect } from "react";

/**
 * How far a Safari tab's map reaches up behind the status bar. Safari starts the page below
 * the status bar and only draws content there once it has scrolled up past the page's top,
 * so the map is made this much taller and kept scrolled down by this much. Pages can't read
 * the status bar's height, so this is more than any iPhone's; the extra sits off screen.
 */
const STATUS_BAR_RISE = 80;

/**
 * Sets `--map-page-height` and `--map-status-bar-rise` on the root element. On iPhone Safari
 * tabs and home-screen apps only; elsewhere the map's CSS fallbacks apply. Kept free of
 * anything outside itself, because it also runs as an inline script before the first paint.
 */
function applyMapPageSize(rise: number) {
  if (!CSS.supports("-webkit-touch-callout", "none") || !matchMedia("(pointer: coarse)").matches)
    return;
  const root = document.documentElement;
  const standalone = matchMedia("(display-mode: standalone)").matches;
  const portrait = matchMedia("(orientation: portrait)").matches;
  const { width, height } = window.screen;
  // Safari tabs extend the canvas behind their toolbar. Home Screen apps can
  // have a shorter web view inset by the system status bar, and can't draw behind it.
  const pageHeight = standalone
    ? window.innerHeight
    : (portrait ? Math.max(width, height) : Math.min(width, height)) + rise;
  root.style.setProperty("--map-page-height", `${pageHeight}px`);
  if (!standalone) root.style.setProperty("--map-status-bar-rise", `${rise}px`);
}

function holdsMapScroll() {
  return (
    CSS.supports("-webkit-touch-callout", "none") &&
    matchMedia("(pointer: coarse)").matches &&
    !matchMedia("(display-mode: standalone)").matches
  );
}

/**
 * Runs in the page as it loads, after the map's markup and before the first paint, so the
 * map is drawn at its full size and already scrolled up behind the status bar.
 */
export const mapPageScript = `(${applyMapPageSize.toString()})(${STATUS_BAR_RISE});
if (document.documentElement.classList.contains("station-map-document") && (${holdsMapScroll.toString()})()) window.scrollTo(0, ${STATUS_BAR_RISE});`;

/**
 * Lets a `.station-map-page` fill the whole iPhone screen, so that its content
 * runs behind Safari's floating toolbar instead of stopping above it, and in a
 * Safari tab behind the status bar too. Keeps the sizes current as the phone turns.
 */
export function useScreenPageHeight() {
  useEffect(() => {
    const update = () => applyMapPageSize(STATUS_BAR_RISE);
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      document.documentElement.style.removeProperty("--map-page-height");
      document.documentElement.style.removeProperty("--map-status-bar-rise");
    };
  }, []);
}

/**
 * While the map is in front, holds the page scrolled so the map's top sits behind the status
 * bar. The map page can't be scrolled by hand, but the router's scroll restoration, rotation
 * and Safari reset it. It must come after `<ScrollRestoration>`, so that it runs after it.
 * `onMap` is true as soon as the map is on its way, because it's shown before its data arrives.
 */
export function MapScrollHold({ onMap, pathname }: { onMap: boolean; pathname: string }) {
  useLayoutEffect(() => {
    if (!onMap || !holdsMapScroll()) return;
    const hold = () => {
      if (window.scrollY !== STATUS_BAR_RISE) window.scrollTo(0, STATUS_BAR_RISE);
    };
    hold();
    window.addEventListener("scroll", hold);
    window.addEventListener("resize", hold);
    return () => {
      window.removeEventListener("scroll", hold);
      window.removeEventListener("resize", hold);
    };
  }, [onMap, pathname]);
  return null;
}
