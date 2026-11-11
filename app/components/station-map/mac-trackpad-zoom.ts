import type { Map, MapWheelEvent } from "maplibre-gl";

const PINCH_GAIN = 0.8;

export function enableMacTrackpadZoom(map: Map): () => void {
  // iPad Safari can report a Mac platform while using touchscreen gestures.
  if (!navigator.platform.startsWith("Mac") || navigator.maxTouchPoints > 0) return () => {};

  const canvas = map.getCanvasContainer();
  const listeners = new AbortController();
  const options = { passive: false, signal: listeners.signal };
  let gestureScale: number | null = null;
  let pendingZoom = 0;
  let frame = 0;

  const queueZoom = (delta: number, originalEvent: Event) => {
    pendingZoom += delta * PINCH_GAIN;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const currentZoom = map.getZoom();
      const zoom = Math.min(
        map.getMaxZoom(),
        Math.max(map.getMinZoom(), currentZoom + pendingZoom)
      );
      pendingZoom = 0;
      if (zoom !== currentZoom) {
        const { clientX, clientY } = originalEvent as MouseEvent;
        const { left, top } = map.getCanvas().getBoundingClientRect();
        const around =
          Number.isFinite(clientX) && Number.isFinite(clientY)
            ? map.unproject([clientX - left, clientY - top])
            : undefined;
        map.zoomTo(zoom, { around, duration: 0 }, { originalEvent });
      }
    });
  };

  const onWheel = (event: MapWheelEvent) => {
    const wheel = event.originalEvent;
    if (
      !map.scrollZoom.isEnabled() ||
      !wheel.ctrlKey ||
      wheel.deltaMode !== WheelEvent.DOM_DELTA_PIXEL ||
      !wheel.deltaY
    )
      return;

    event.preventDefault();
    wheel.preventDefault();
    // Chromium encodes the pinch's scale ratio as -100 × ln(scale).
    if (gestureScale === null) queueZoom(-wheel.deltaY / (100 * Math.LN2), wheel);
  };

  // Safari exposes the cumulative scale of the desktop gesture directly.
  canvas.addEventListener(
    "gesturestart",
    (event) => {
      if (!map.scrollZoom.isEnabled()) return;
      event.preventDefault();
      gestureScale = 1;
    },
    options
  );
  canvas.addEventListener(
    "gesturechange",
    (event) => {
      if (gestureScale === null) return;
      event.preventDefault();
      const { scale } = event as Event & { scale: number };
      if (!Number.isFinite(scale) || scale <= 0 || scale === gestureScale) return;
      queueZoom(Math.log2(scale / gestureScale), event);
      gestureScale = scale;
    },
    options
  );
  canvas.addEventListener(
    "gestureend",
    (event) => {
      if (gestureScale !== null) event.preventDefault();
      gestureScale = null;
    },
    options
  );
  map.on("wheel", onWheel);

  return () => {
    cancelAnimationFrame(frame);
    listeners.abort();
    map.off("wheel", onWheel);
  };
}
