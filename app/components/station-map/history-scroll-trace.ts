const enabled =
  import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("historyTrace") === "1";
const endpoint = "/__history-scroll-trace";
const session = enabled ? Math.random().toString(36).slice(2) : "";
type Fields = Record<string, string | number | boolean | null>;
const events: Fields[] = [];
let sequence = 0;
let timer: number | undefined;

function flush() {
  window.clearTimeout(timer);
  timer = undefined;
  if (!events.length) return;
  const batch = events.splice(0, 100);
  if (events.length) timer = window.setTimeout(flush, 900);
  void fetch(endpoint, {
    method: "POST",
    body: JSON.stringify(batch),
    keepalive: true,
  })
    .then((response) => {
      if (!response.ok) throw new Error("Trace upload failed");
    })
    .catch(() => {
      events.unshift(...batch);
      if (events.length > 250) events.splice(0, events.length - 250);
      timer ??= window.setTimeout(flush, 1500);
    });
}

export function traceHistory(event: string, fields: Fields = {}) {
  if (!enabled) return;
  events.push({ session, sequence: ++sequence, t: performance.now(), event, ...fields });
  timer ??= window.setTimeout(flush, 900);
}

export function traceHistoryScroll(event: string, scroller: HTMLElement, fields?: Fields) {
  if (!enabled) return;
  const max = scroller.scrollWidth - scroller.clientWidth;
  traceHistory(event, {
    left: scroller.scrollLeft,
    max,
    distance: max - scroller.scrollLeft,
    ...fields,
  });
}

export function observeHistoryScroll(scroller: HTMLElement) {
  if (!enabled) return;
  let frame = 0;
  let sampleUntil = 0;
  let lastFrame: number | undefined;
  let lastLeft: number | undefined;
  let gesture = 0;
  function sample(now: number) {
    const left = scroller.scrollLeft;
    traceHistoryScroll("frame", scroller, {
      gesture,
      dt: lastFrame === undefined ? null : now - lastFrame,
      delta: lastLeft === undefined ? null : left - lastLeft,
    });
    lastFrame = now;
    lastLeft = left;
    frame = now < sampleUntil ? requestAnimationFrame(sample) : 0;
  }
  function wake(duration = 500) {
    sampleUntil = performance.now() + duration;
    if (!frame) {
      lastFrame = undefined;
      lastLeft = undefined;
      frame = requestAnimationFrame(sample);
    }
  }
  function touch(event: TouchEvent) {
    if (event.type === "touchstart") gesture++;
    const point = event.changedTouches[0];
    traceHistoryScroll(event.type, scroller, {
      gesture,
      x: point?.clientX ?? null,
      y: point?.clientY ?? null,
      eventTime: event.timeStamp,
      touches: event.touches.length,
      cancelable: event.cancelable,
    });
    wake(900);
  }
  const touches = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;
  for (const event of touches) scroller.addEventListener(event, touch, { passive: true });
  const scroll = () => wake();
  scroller.addEventListener("scroll", scroll, { passive: true });
  traceHistoryScroll("scroller.attached", scroller, {
    width: scroller.clientWidth,
    scrollend: "onscrollend" in scroller,
  });
  return () => {
    for (const event of touches) scroller.removeEventListener(event, touch);
    scroller.removeEventListener("scroll", scroll);
    cancelAnimationFrame(frame);
    traceHistory("scroller.detached");
  };
}

if (enabled) {
  traceHistory("session", {
    startedAt: new Date().toISOString(),
    agent: navigator.userAgent,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
  });
  window.addEventListener("pagehide", flush);
}
