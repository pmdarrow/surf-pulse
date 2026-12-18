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
  draggedSheetTop,
  projectedSheetStop,
  sheetSnapMotion,
  sheetSpringMotion,
  type SheetPosition,
  type SheetStop,
} from "./station-sheet-motion";
import { observeSheetSwipe } from "./sheet-swipe-trace";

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
}

type PointerDrag = Drag & { pointerId: number; captureTarget: Element; downOnly: boolean };
type TouchGesture = {
  area: HTMLElement;
  origin: Point;
  touchId: number;
  downOnly: boolean;
  drag?: Drag;
};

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
  };
}

function dragDirection(startX: number, startY: number, point: Point, verticalOnly = false) {
  const x = verticalOnly ? 0 : Math.abs(point.clientX - startX);
  const y = point.clientY - startY;
  if (Math.max(x, Math.abs(y)) < 5) return null;
  if (x > Math.abs(y)) return "horizontal";
  return y < 0 ? "up" : "down";
}

function track(drag: Drag, top: number, time: number) {
  drag.samples = drag.samples.filter((sample) => time - sample.time <= VELOCITY_WINDOW);
  drag.samples.push({ top, time });
}

function dragTop(drag: Drag, point: Point) {
  return draggedSheetTop(
    drag.startTop,
    point.clientY - drag.startY,
    drag.stops[0].top,
    drag.stops[2].top
  );
}

const sheetTransform = (offset: number) => `translate3d(0, ${offset}px, 0)`;

function moveDrag(sheet: HTMLElement, drag: Drag, point: Point, cancelSpring: () => void) {
  if (!drag.moved) {
    const renderedTop = sheet.getBoundingClientRect().top - drag.mapTop;
    if (Math.abs(renderedTop - drag.startTop) > 0.5) {
      // The snap may have advanced while the gesture was crossing the drag threshold.
      drag.startTop = renderedTop;
      drag.startY = point.clientY;
      drag.samples = [];
    }
  }

  const top = dragTop(drag, point);
  track(drag, top, point.timeStamp);
  const offset = top - drag.stops[0].top;

  const starting = !drag.moved;
  if (starting) {
    drag.moved = true;
    sheet.dataset.dragging = "true";
  }

  // Touch input can arrive after a frame callback. Apply its position immediately so
  // the next callback can't coalesce it with the following sample or discard it on release.
  if (starting || offset !== drag.offset) {
    drag.offset = offset;
    sheet.style.transform = sheetTransform(offset);
  }
  if (starting) cancelSpring();
}

function clearDrag(sheet: HTMLElement) {
  delete sheet.dataset.dragging;
  sheet.style.removeProperty("transform");
}

function setSnapDuration(sheet: HTMLElement, duration: number) {
  const time = `${duration}ms`;
  sheet.style.setProperty("--station-sheet-snap-duration", time);
  sheet
    .querySelector<HTMLElement>(".station-sheet-spacer")
    ?.style.setProperty("--station-sheet-snap-duration", time);
}

function configureSnap(sheet: HTMLElement, stop: SheetStop, fromTop: number) {
  const motion = sheetSnapMotion(stop.position, stop.top - fromTop);
  setSnapDuration(sheet, motion.duration);
  sheet.style.transitionTimingFunction = motion.easing;
}

function releaseVelocity(drag: Drag, top: number, time: number) {
  track(drag, top, time);
  const first = drag.samples[0];
  const elapsed = time - first.time;
  return elapsed >= 8 ? (top - first.top) / elapsed : 0;
}

const isNarrow = () => matchMedia("(width < 48rem)").matches;
const isInteractive = (target: Element) => target.closest("button, a, input");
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
  const pendingSnap = useRef<HTMLElement | null>(null);
  const activeSpring = useRef<{ sheet: HTMLElement; animation: Animation } | null>(null);
  const suppressClick = useRef(false);

  const cancelSpring = useCallback(() => {
    const spring = activeSpring.current;
    if (!spring) return;
    activeSpring.current = null;
    spring.animation.cancel();
    delete spring.sheet.dataset.settling;
  }, []);

  useEffect(() => cancelSpring, [cancelSpring]);

  useEffect(() => {
    const sheet = detailsRef.current;
    if (sheet) return observeSheetSwipe(sheet);
  }, [detailsRef]);

  const settle = useCallback(
    (
      sheet: HTMLElement,
      stops: SheetStop[],
      stop: SheetStop,
      fromTop: number,
      velocity: number
    ) => {
      cancelSpring();
      const fullTop = stops[0].top;
      const motion = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? null
        : sheetSpringMotion(stop, fromTop, velocity, fullTop, stops[2].top);
      setSnapDuration(sheet, motion?.duration ?? 0);
      if (!motion) return;

      sheet.dataset.settling = "true";
      const animation = sheet.animate(
        motion.samples.map(({ top, time }) => ({
          offset: time / motion.duration,
          transform: sheetTransform(top - fullTop),
        })),
        { duration: motion.duration, fill: "backwards" }
      );
      const spring = { sheet, animation };
      activeSpring.current = spring;
      const clear = () => {
        if (activeSpring.current !== spring) return;
        activeSpring.current = null;
        delete sheet.dataset.settling;
      };
      void animation.finished.then(clear, clear);
    },
    [cancelSpring]
  );

  const finishDrag = useCallback(
    (sheet: HTMLElement, drag: Drag, top: number, time: number) => {
      const velocity = releaseVelocity(drag, top, time);
      const stop = projectedSheetStop(drag.stops, top, velocity);
      // The spring starts at the last transform applied during the drag.
      settle(sheet, drag.stops, stop, drag.stops[0].top + drag.offset, velocity);
      if (stop.position === position) {
        clearDrag(sheet);
        return;
      }
      pendingSnap.current = sheet;
      setPosition(stop.position);
    },
    [position, setPosition, settle]
  );

  useLayoutEffect(() => {
    const sheet = pendingSnap.current;
    if (!sheet) return;
    // Keep the rendered drag offset until React has committed the new CSS stop.
    pendingSnap.current = null;
    clearDrag(sheet);
  }, [position]);

  useEffect(() => {
    const sheet = detailsRef.current;
    const content = scrollRef.current;
    if (!sheet || !content) return;
    let gesture: TouchGesture | null = null;

    function stopTracking() {
      gesture?.area.removeEventListener("touchmove", move);
      if (gesture?.drag?.moved && sheet) clearDrag(sheet);
      gesture = null;
    }

    function start(event: TouchEvent) {
      if (gesture) stopTracking();
      if (!sheet || !content || position === "closed" || event.touches.length !== 1 || !isNarrow())
        return;
      if (!(event.target instanceof Element) || isInteractive(event.target)) return;
      const dragArea = event.target.closest<HTMLElement>("[data-sheet-drag]");
      if (!dragArea) return;
      const downOnly = dragArea === content && position === "full";
      if (downOnly && content.scrollTop > 1) return;
      const touch = event.touches[0];
      gesture = {
        area: dragArea,
        origin: touchPoint(touch, event),
        touchId: touch.identifier,
        downOnly,
      };
      // Only intercept movement for a possible sheet drag. Native scrolling owns
      // the rest of the gesture once its direction is known.
      dragArea.addEventListener("touchmove", move, { passive: false });
    }

    function move(event: TouchEvent) {
      if (!gesture || !sheet) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== gesture.touchId || !event.cancelable) {
        stopTracking();
        return;
      }
      const point = touchPoint(touch, event);
      if (!gesture.drag) {
        const { origin, downOnly } = gesture;
        const direction = dragDirection(origin.clientX, origin.clientY, point);
        if (!direction) return;
        if (direction === "horizontal" || (downOnly && direction === "up")) {
          stopTracking();
          return;
        }
        // A long press may have selected text before the finger starts moving.
        const selection = sheet.ownerDocument.getSelection();
        if (selection && !selection.isCollapsed && sheet.contains(selection.anchorNode)) {
          stopTracking();
          return;
        }
        // Measure the sheet only after ruling out native vertical and horizontal scrolling.
        const drag = startDrag(sheet, activeSpring.current ? point : origin);
        if (!drag) {
          stopTracking();
          return;
        }
        gesture.drag = drag;
      }
      event.preventDefault();
      suppressClick.current = true;
      moveDrag(sheet, gesture.drag, point, cancelSpring);
    }

    function end(event: TouchEvent) {
      if (!gesture || !sheet) return;
      const { area, drag, touchId } = gesture;
      const touch = Array.from(event.changedTouches).find(
        ({ identifier }) => identifier === touchId
      );
      if (!touch) return;
      area.removeEventListener("touchmove", move);
      gesture = null;
      if (drag?.moved)
        finishDrag(sheet, drag, dragTop(drag, touchPoint(touch, event)), event.timeStamp);
    }

    sheet.addEventListener("touchstart", start, { passive: true });
    sheet.addEventListener("touchend", end, { passive: true });
    sheet.addEventListener("touchcancel", stopTracking);
    return () => {
      stopTracking();
      if (dragRef.current) {
        if (dragRef.current.moved) clearDrag(sheet);
        dragRef.current = null;
      }
      sheet.removeEventListener("touchstart", start);
      sheet.removeEventListener("touchend", end);
      sheet.removeEventListener("touchcancel", stopTracking);
    };
  }, [detailsRef, scrollRef, position, finishDrag, cancelSpring]);

  function reset(sheet: HTMLElement) {
    if (dragRef.current?.moved) clearDrag(sheet);
    dragRef.current = null;
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressClick.current = false;
      const sheet = event.currentTarget;
      const target = event.target;
      if (position === "closed" || !(target instanceof Element)) return;
      // The handle already disables touch scrolling via touch-action.
      const handle = target.closest("[data-sheet-handle]");
      if (
        !handle &&
        (event.pointerType === "touch" || isInteractive(target) || hasDirectText(target))
      )
        return;
      if (!isNarrow()) return;
      const dragArea = target.closest("[data-sheet-drag]");
      if (!dragArea) return;
      const fromContent = dragArea === scrollRef.current;
      const downOnly = fromContent && position === "full";
      if (downOnly && dragArea.scrollTop > 1) return;
      const drag = startDrag(sheet, event);
      if (!drag) return;
      const captureTarget = handle ?? dragArea;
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
        const direction = dragDirection(
          drag.startX,
          drag.startY,
          event,
          drag.captureTarget.hasAttribute("data-sheet-handle")
        );
        if (!direction) return;
        if (direction === "horizontal" || (drag.downOnly && direction === "up")) {
          reset(sheet);
          return;
        }
        suppressClick.current = true;
      }
      moveDrag(sheet, drag, event, cancelSpring);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      if (drag.moved) {
        // Safari can report stale coordinates on a touch pointerup.
        const top =
          event.pointerType === "touch" ? drag.stops[0].top + drag.offset : dragTop(drag, event);
        finishDrag(event.currentTarget, drag, top, event.timeStamp);
      }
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
      // Changing inherited styles like pointer-events makes Safari restyle the entire
      // history before it can draw the slide. Ignore clicks here while the sheet exits.
      if (position === "closed") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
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
        const stops = measureStops(sheet, mapRect);
        const stop = stops.find((stop) => stop.position === nextPosition);
        if (stop) {
          const renderedTop = sheet.getBoundingClientRect().top - mapRect.top;
          if (activeSpring.current) settle(sheet, stops, stop, renderedTop, 0);
          else configureSnap(sheet, stop, renderedTop);
        }
      }
      setPosition(nextPosition);
    },
    [detailsRef, position, setPosition, settle]
  );

  return { handlers, snapTo };
}
