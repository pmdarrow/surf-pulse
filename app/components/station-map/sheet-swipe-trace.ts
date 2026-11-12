const enabled =
  import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("swipeTrace") === "1";

const session = enabled ? Math.random().toString(36).slice(2) : "";
let sequence = 0;

export function observeSheetSwipe(sheet: HTMLElement) {
  if (!enabled) return;

  type Input = Pick<PointerEvent, "clientX" | "clientY">;
  type Row = Record<string, string | number | boolean>;
  type Swipe = {
    rows: Row[];
    stream: "pointer" | "touch";
    id: number;
    origin: Input;
    last: Input;
    moved: boolean;
    released: boolean;
  };
  const body = sheet.querySelector<HTMLElement>(".station-details-scroll");
  const plotSelector = '[aria-label="Station history plots"]';
  const queued: Row[][] = [];
  let swipe: Swipe | null = null;
  let frame = 0;
  let settleTimer = 0;

  function record(event: string, fields: Row) {
    if (swipe && swipe.rows.length < 1800) {
      swipe.rows.push({ event: `swipe.${event}`, t: performance.now(), ...fields });
    }
  }

  function sample(time: number) {
    if (!swipe) return;
    record("frame", { time });
    frame = requestAnimationFrame(sample);
  }

  const observer = new MutationObserver(() => {
    if (!swipe) return;
    const dragging = sheet.dataset.dragging === "true";
    swipe.moved ||= dragging;
    record("write", {
      transform: sheet.style.transform,
      dragging,
      position: sheet.dataset.position ?? "",
      settling: sheet.dataset.settling === "true",
    });
  });

  function input(phase: string, event: Event, point: Input) {
    if (!swipe) return;
    const { origin } = swipe;
    swipe.moved ||= Math.hypot(point.clientX - origin.clientX, point.clientY - origin.clientY) >= 5;
    swipe.last = point;
    record("input", { phase, time: event.timeStamp, x: point.clientX, y: point.clientY });
  }

  function start(event: Event, point: Input, stream: Swipe["stream"], id: number, kind: string) {
    if ((swipe && !swipe.released) || !(event.target instanceof Element)) return;
    const handle = event.target.closest("[data-sheet-handle]");
    const area = event.target.closest("[data-sheet-drag]");
    if (!area || (!handle && event.target.closest("button, a, input"))) return;
    if (swipe) complete(false);
    swipe = { rows: [], stream, id, origin: point, last: point, moved: false, released: false };
    const areaBounds = (handle ?? area).getBoundingClientRect();
    record("start", {
      station: sheet.querySelector("h2")?.textContent ?? "",
      position: sheet.dataset.position ?? "",
      surface: handle ? "handle" : area.matches(".station-details-scroll") ? "body" : "header",
      stream,
      kind,
      trusted: event.isTrusted,
      width: window.innerWidth,
      height: window.innerHeight,
      visualHeight: window.visualViewport?.height ?? window.innerHeight,
      scale: window.devicePixelRatio,
      agent: navigator.userAgent,
      areaX: areaBounds.left,
      areaY: areaBounds.top,
      overPlot: !!event.target.closest(plotSelector),
      scrollTop: body?.scrollTop ?? 0,
      chartLeft: body?.querySelector(plotSelector)?.scrollLeft ?? 0,
      startedAt: new Date().toISOString(),
    });
    input("down", event, point);
    observer.observe(sheet, {
      attributeFilter: ["style", "data-dragging", "data-position", "data-settling"],
    });
    frame = requestAnimationFrame(sample);
  }

  function finish(phase: string, event: Event, point: Input) {
    if (!swipe || swipe.released) return;
    input(phase, event, point);
    swipe.released = true;
    if (swipe.moved) settleTimer = window.setTimeout(complete, 1000);
    else complete();
  }

  function complete(upload = true) {
    if (swipe?.moved) {
      record("end", { position: sheet.dataset.position ?? "", connected: sheet.isConnected });
      queued.push(swipe.rows);
    }
    swipe = null;
    observer.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(settleTimer);
    if (!upload) return;
    // Upload after settling, or after the last swipe in a series.
    for (const rows of queued.splice(0)) {
      const gesture = ++sequence;
      void fetch("/__history-scroll-trace", {
        method: "POST",
        body: JSON.stringify(rows.map((row) => ({ session, gesture, ...row }))),
      })
        .then((response) => {
          if (!response.ok) throw new Error(`Swipe trace returned ${response.status}`);
        })
        .catch((error: unknown) => console.error("Swipe trace upload failed", error));
    }
  }

  function scroll(event: Event) {
    if (!swipe || !(event.target instanceof HTMLElement)) return;
    if (event.target === body) record("scroll", { axis: "y", offset: body.scrollTop });
    else if (event.target.matches(plotSelector)) {
      record("scroll", { axis: "x", offset: event.target.scrollLeft });
    }
  }

  function pointer(event: PointerEvent) {
    if (!event.isPrimary) return;
    if (event.type === "pointerdown") {
      if (event.button !== 0) return;
      if (
        event.pointerType === "touch" &&
        !(event.target instanceof Element && event.target.closest("[data-sheet-handle]"))
      )
        return;
      start(event, event, "pointer", event.pointerId, event.pointerType);
    } else if (swipe?.stream === "pointer" && !swipe.released && swipe.id === event.pointerId) {
      if (event.type === "pointermove") input("move", event, event);
      else finish(event.type === "pointerup" ? "up" : "cancel", event, event);
    }
  }

  function touch(event: TouchEvent) {
    if (event.type === "touchstart") {
      if (
        event.touches.length === 1 &&
        !(event.target instanceof Element && event.target.closest("[data-sheet-handle]"))
      ) {
        const point = event.touches[0];
        start(event, point, "touch", point.identifier, "touch");
      }
    } else if (swipe?.stream === "touch" && !swipe.released) {
      const point = event.changedTouches[0];
      if (point && point.identifier !== swipe.id) return;
      if (event.type === "touchcancel") finish("cancel", event, point ?? swipe.last);
      else if (point && event.type === "touchmove") input("move", event, point);
      else if (point) finish("up", event, point);
    }
  }

  const pointerEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
  const touchEvents = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
  for (const event of pointerEvents)
    sheet.addEventListener(event, pointer, { capture: true, passive: true });
  for (const event of touchEvents)
    sheet.addEventListener(event, touch, { capture: true, passive: true });
  sheet.addEventListener("scroll", scroll, { capture: true, passive: true });
  return () => {
    for (const event of pointerEvents) sheet.removeEventListener(event, pointer, true);
    for (const event of touchEvents) sheet.removeEventListener(event, touch, true);
    sheet.removeEventListener("scroll", scroll, true);
    complete();
  };
}
