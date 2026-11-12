import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  projectedSheetStop,
  sheetSnapMotion,
  type SheetPosition,
  type SheetStop,
} from "./station-sheet-motion";

type Sample = { top: number; time: number };
type Point = Pick<PointerEvent, "clientX" | "clientY" | "timeStamp">;

interface Drag {
  startX: number;
  startY: number;
  startTop: number;
  mapTop: number;
  stops: SheetStop[];
  samples: Sample[];
  moved: boolean;
  offset: number;
  frame: number | null;
}

type PointerDrag = Drag & { pointerId: number; captureTarget: Element; downOnly: boolean };

const VELOCITY_WINDOW = 72;

function measureStops(sheet: HTMLElement, { top, bottom }: DOMRect): SheetStop[] {
  const style = getComputedStyle(sheet);
  const full = parseFloat(style.top) || 0;
  const closed = bottom - top;
  const halfHeight = parseFloat(style.getPropertyValue("--station-sheet-half-height"));
  const viewport = window.visualViewport;
  const height = viewport?.height ?? window.innerHeight;
  const visibleHeight = Math.min(bottom, (viewport?.offsetTop ?? 0) + height) - top;
  // Match the CSS stop even when Safari's toolbar changes the visual viewport.
  const half = Math.max(
    full,
    Number.isFinite(halfHeight) ? closed - halfHeight : visibleHeight - height / 2
  );
  return [
    { position: "full", top: full },
    { position: "half", top: half },
    { position: "closed", top: closed },
  ];
}

function startDrag(sheet: HTMLElement, point: Point): Drag | null {
  const mapRect = sheet.parentElement?.getBoundingClientRect();
  if (!mapRect) return null;
  const startTop = sheet.getBoundingClientRect().top - mapRect.top;
  return {
    startX: point.clientX,
    startY: point.clientY,
    startTop,
    mapTop: mapRect.top,
    stops: measureStops(sheet, mapRect),
    samples: [{ top: startTop, time: point.timeStamp }],
    moved: false,
    offset: 0,
    frame: null,
  };
}

function dragDirection(drag: Drag, point: Point) {
  const x = Math.abs(point.clientX - drag.startX);
  const y = point.clientY - drag.startY;
  if (Math.max(x, Math.abs(y)) < 5) return null;
  if (x > Math.abs(y)) return "horizontal";
  return y < 0 ? "up" : "down";
}

function track(drag: Drag, top: number, time: number) {
  drag.samples = drag.samples.filter((sample) => time - sample.time <= VELOCITY_WINDOW);
  drag.samples.push({ top, time });
}

function dragTop(drag: Drag, point: Point) {
  const top = drag.startTop + point.clientY - drag.startY;
  return Math.max(drag.stops[0].top, Math.min(top, drag.stops[2].top));
}

function moveDrag(sheet: HTMLElement, drag: Drag, point: Point) {
  if (!drag.moved) {
    const renderedTop = sheet.getBoundingClientRect().top - drag.mapTop;
    if (Math.abs(renderedTop - drag.startTop) > 0.5) {
      // The snap may have advanced while the gesture was crossing the drag threshold.
      drag.startTop = renderedTop;
      drag.startY = point.clientY;
      drag.samples = [];
    }
    sheet.dataset.dragging = "true";
    sheet.style.removeProperty("--station-sheet-snap-duration");
    sheet.style.removeProperty("--station-sheet-snap-easing");
  }

  const top = dragTop(drag, point);
  track(drag, top, point.timeStamp);
  drag.offset = top - drag.stops[0].top;

  if (!drag.moved) {
    drag.moved = true;
    sheet.style.setProperty("--station-sheet-drag-offset", `${drag.offset}px`);
    return;
  }

  if (drag.frame !== null) return;

  drag.frame = requestAnimationFrame(() => {
    drag.frame = null;
    sheet.style.setProperty("--station-sheet-drag-offset", `${drag.offset}px`);
  });
}

function clearDrag(sheet: HTMLElement, drag: Drag) {
  if (drag.frame !== null) {
    cancelAnimationFrame(drag.frame);
    drag.frame = null;
  }
  delete sheet.dataset.dragging;
  sheet.style.removeProperty("--station-sheet-drag-offset");
}

function configureSnap(sheet: HTMLElement, stop: SheetStop, fromTop: number, velocity: number) {
  const motion = sheetSnapMotion(stop.position, stop.top - fromTop, velocity);
  sheet.style.setProperty("--station-sheet-snap-duration", `${motion.duration}ms`);
  sheet.style.setProperty("--station-sheet-snap-easing", motion.easing);
}

function releaseDrag(sheet: HTMLElement, drag: Drag, point: Point): SheetPosition {
  const top = dragTop(drag, point);
  track(drag, top, point.timeStamp);
  const first = drag.samples[0];
  const elapsed = point.timeStamp - first.time;
  const velocity = elapsed >= 8 ? (top - first.top) / elapsed : 0;
  const stop = projectedSheetStop(drag.stops, top, velocity);
  // Settle from the last rendered location, even if a drag frame is still queued.
  const renderedTop = sheet.getBoundingClientRect().top - drag.mapTop;
  configureSnap(sheet, stop, renderedTop, velocity);
  return stop.position;
}

const isNarrow = () => matchMedia("(width < 48rem)").matches;
const isInteractive = (target: Element) =>
  target.closest("button:not([data-sheet-handle]), a, input");
const hasDirectText = (target: Element) =>
  Array.from(target.childNodes).some(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()
  );
const touchPoint = (touch: Touch, event: TouchEvent): Point => ({
  clientX: touch.clientX,
  clientY: touch.clientY,
  timeStamp: event.timeStamp,
});

export function useStationSheetDrag(
  detailsRef: RefObject<HTMLElement | null>,
  scrollRef: RefObject<HTMLDivElement | null>,
  position: SheetPosition,
  setPosition: (position: SheetPosition) => void
) {
  const dragRef = useRef<PointerDrag | null>(null);
  const pendingSnap = useRef<{ sheet: HTMLElement; drag: Drag } | null>(null);
  const suppressClick = useRef(false);

  const finishDrag = useCallback(
    (sheet: HTMLElement, drag: Drag, point: Point) => {
      const target = releaseDrag(sheet, drag, point);
      if (target === position) {
        clearDrag(sheet, drag);
        return;
      }
      if (drag.frame !== null) {
        cancelAnimationFrame(drag.frame);
        drag.frame = null;
      }
      pendingSnap.current = { sheet, drag };
      setPosition(target);
    },
    [position, setPosition]
  );

  useLayoutEffect(() => {
    const snap = pendingSnap.current;
    if (!snap) return;
    // Keep the rendered drag offset until React has committed the new CSS stop.
    pendingSnap.current = null;
    clearDrag(snap.sheet, snap.drag);
  }, [position]);

  useEffect(() => {
    const sheet = detailsRef.current;
    const content = scrollRef.current;
    if (!sheet || !content) return;
    let gesture: (Drag & { touchId: number; downOnly: boolean }) | null = null;

    function stopTracking() {
      sheet?.removeEventListener("touchmove", move);
      if (gesture?.moved && sheet) clearDrag(sheet, gesture);
      gesture = null;
    }

    function start(event: TouchEvent) {
      if (gesture) stopTracking();
      if (!sheet || !content || position === "closed" || event.touches.length !== 1 || !isNarrow())
        return;
      if (!(event.target instanceof Element) || isInteractive(event.target)) return;
      const dragArea = event.target.closest("[data-sheet-drag]");
      if (!dragArea) return;
      const downOnly = dragArea === content && position === "full";
      if (downOnly && content.scrollTop > 1) return;
      const touch = event.touches[0];
      const drag = startDrag(sheet, touchPoint(touch, event));
      if (!drag) return;
      gesture = { ...drag, touchId: touch.identifier, downOnly };
      // Only intercept movement for a possible sheet drag. Native scrolling owns
      // the rest of the gesture once its direction is known.
      sheet.addEventListener("touchmove", move, { passive: false });
    }

    function move(event: TouchEvent) {
      const drag = gesture;
      if (!drag || !sheet) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== drag.touchId || !event.cancelable) {
        stopTracking();
        return;
      }
      const point = touchPoint(touch, event);
      if (!drag.moved) {
        // A long press may have selected text before the finger starts moving.
        const selection = sheet.ownerDocument.getSelection();
        const onHandle =
          event.target instanceof Element && event.target.closest("[data-sheet-handle]");
        if (
          !onHandle &&
          selection &&
          !selection.isCollapsed &&
          sheet.contains(selection.anchorNode)
        ) {
          stopTracking();
          return;
        }
        const direction = dragDirection(drag, point);
        if (!direction) return;
        if (direction === "horizontal" || (drag.downOnly && direction === "up")) {
          stopTracking();
          return;
        }
      }
      event.preventDefault();
      suppressClick.current = true;
      moveDrag(sheet, drag, point);
    }

    function end(event: TouchEvent) {
      const drag = gesture;
      if (!drag || !sheet) return;
      const touch = Array.from(event.changedTouches).find(
        ({ identifier }) => identifier === drag.touchId
      );
      if (!touch) return;
      gesture = null;
      stopTracking();
      if (drag.moved) finishDrag(sheet, drag, touchPoint(touch, event));
    }

    sheet.addEventListener("touchstart", start, { passive: true });
    sheet.addEventListener("touchend", end);
    sheet.addEventListener("touchcancel", stopTracking);
    return () => {
      stopTracking();
      if (dragRef.current) {
        clearDrag(sheet, dragRef.current);
        dragRef.current = null;
      }
      sheet.removeEventListener("touchstart", start);
      sheet.removeEventListener("touchend", end);
      sheet.removeEventListener("touchcancel", stopTracking);
    };
  }, [detailsRef, scrollRef, position, finishDrag]);

  function reset(sheet: HTMLElement) {
    if (dragRef.current?.moved) clearDrag(sheet, dragRef.current);
    dragRef.current = null;
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressClick.current = false;
      const sheet = event.currentTarget;
      const target = event.target;
      if (
        event.pointerType === "touch" ||
        position === "closed" ||
        !isNarrow() ||
        !(target instanceof Element) ||
        isInteractive(target) ||
        hasDirectText(target)
      )
        return;
      const dragArea = target.closest("[data-sheet-drag]");
      if (!dragArea) return;
      const fromContent = dragArea === scrollRef.current;
      const downOnly = fromContent && position === "full";
      if (downOnly && dragArea.scrollTop > 1) return;
      const drag = startDrag(sheet, event);
      if (!drag) return;
      const captureTarget = target.closest("[data-sheet-handle]") ?? dragArea;
      dragRef.current = {
        ...drag,
        pointerId: event.pointerId,
        captureTarget,
        downOnly,
      };
      captureTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const sheet = event.currentTarget;
      if (!drag.moved) {
        const direction = dragDirection(drag, event);
        if (!direction) return;
        if (direction === "horizontal" || (drag.downOnly && direction === "up")) {
          reset(sheet);
          return;
        }
        suppressClick.current = true;
      }
      moveDrag(sheet, drag, event);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      if (drag.moved) finishDrag(event.currentTarget, drag, event);
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      if (dragRef.current?.pointerId === event.pointerId) reset(event.currentTarget);
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      const drag = dragRef.current;
      if (drag?.pointerId === event.pointerId && event.target === drag.captureTarget) {
        reset(event.currentTarget);
      }
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (event.detail > 0 && suppressClick.current) {
        event.stopPropagation();
        suppressClick.current = false;
      }
    },
  };

  const snapTo = useCallback(
    (nextPosition: SheetPosition) => {
      if (position === "closed") return;
      const sheet = detailsRef.current;
      const mapRect = isNarrow() ? sheet?.parentElement?.getBoundingClientRect() : undefined;
      if (sheet && mapRect) {
        const stop = measureStops(sheet, mapRect).find((stop) => stop.position === nextPosition);
        const renderedTop = sheet.getBoundingClientRect().top - mapRect.top;
        if (stop) configureSnap(sheet, stop, renderedTop, 0);
      }
      setPosition(nextPosition);
    },
    [detailsRef, position, setPosition]
  );

  return { handlers, snapTo };
}
