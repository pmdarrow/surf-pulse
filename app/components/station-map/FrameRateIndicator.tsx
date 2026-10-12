import { useEffect, useState } from "react";

export function FrameRateIndicator() {
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    let frame = 0;
    let sampleStartedAt: number | undefined;
    let frames = 0;

    // Sample browser frame callbacks, including time spent on missed frames.
    // Only this small component updates, at most twice per second.
    const sample = (timestamp: number) => {
      if (sampleStartedAt === undefined) {
        sampleStartedAt = timestamp;
      } else {
        frames++;
        const elapsed = timestamp - sampleStartedAt;
        if (elapsed >= 500) {
          setFps(Math.round((frames * 1000) / elapsed));
          sampleStartedAt = timestamp;
          frames = 0;
        }
      }
      frame = requestAnimationFrame(sample);
    };

    const reset = () => {
      cancelAnimationFrame(frame);
      sampleStartedAt = undefined;
      frames = 0;
      setFps(null);
      if (!document.hidden) frame = requestAnimationFrame(sample);
    };

    if (!document.hidden) frame = requestAnimationFrame(sample);
    document.addEventListener("visibilitychange", reset);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);

  return (
    <div
      data-fps-indicator
      aria-label="Estimated frame rate"
      title="Estimated frame rate from browser frame callbacks"
      className="pointer-events-none absolute top-3 left-3 z-20 rounded-md bg-slate-900/90 px-2 py-1 font-mono text-xs text-white shadow-sm"
    >
      <span className="inline-block min-w-[3ch] text-right tabular-nums">{fps ?? "—"}</span>
      <span className="ml-1 text-slate-300">FPS</span>
    </div>
  );
}
