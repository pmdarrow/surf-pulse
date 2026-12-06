import { useEffect } from "react";

/**
 * Lets a `.station-map-page` fill the whole iPhone screen, so that its content
 * runs behind Safari's floating toolbar instead of stopping above it. The page
 * reads the height from `--map-page-height`.
 */
export function useScreenPageHeight() {
  useEffect(() => {
    if (!CSS.supports("-webkit-touch-callout", "none") || !matchMedia("(pointer: coarse)").matches)
      return;
    const root = document.documentElement;
    const standalone = matchMedia("(display-mode: standalone)").matches;
    let previousHeight = 0;
    const update = () => {
      const portrait = matchMedia("(orientation: portrait)").matches;
      const { width, height } = window.screen;
      // Safari tabs extend the canvas behind their toolbar. Home Screen apps can
      // have a shorter web view inset by the system status bar.
      const pageHeight = standalone
        ? window.innerHeight
        : portrait
          ? Math.max(width, height)
          : Math.min(width, height);
      if (pageHeight === previousHeight) return;
      previousHeight = pageHeight;
      root.style.setProperty("--map-page-height", `${pageHeight}px`);
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      root.style.removeProperty("--map-page-height");
    };
  }, []);
}
