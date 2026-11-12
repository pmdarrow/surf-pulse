import { describe, expect, it } from "vitest";
import {
  draggedSheetTop,
  projectedSheetStop,
  sheetSnapMotion,
  sheetSpringMotion,
  type SheetStop,
} from "../station-sheet-motion";

const stops: SheetStop[] = [
  { position: "full", top: 56 },
  { position: "half", top: 422 },
  { position: "closed", top: 844 },
];

describe("draggedSheetTop", () => {
  it("resists upward overdrag without jumping when the sheet is caught above full", () => {
    const overdrag = draggedSheetTop(56, -20, 56, 844);
    expect(overdrag).toBeGreaterThan(36);
    expect(overdrag).toBeLessThan(56);
    expect(draggedSheetTop(overdrag, 0, 56, 844)).toBeCloseTo(overdrag);
    expect(draggedSheetTop(55.5, 0, 56, 844)).toBe(55.5);
    expect(draggedSheetTop(overdrag, 20, 56, 844)).toBeCloseTo(56);
  });
});

describe("projectedSheetStop", () => {
  it("lands at half when a downward flick just crosses it", () => {
    expect(projectedSheetStop(stops, 425, 4).position).toBe("half");
  });

  it("uses flick velocity to move to the adjacent stop before the midpoint", () => {
    expect(projectedSheetStop(stops, 350, -1.1).position).toBe("full");
    expect(projectedSheetStop(stops, 530, 1.1).position).toBe("closed");
  });

  it("uses distance alone after the gesture pauses", () => {
    expect(projectedSheetStop(stops, 350, 0).position).toBe("half");
    expect(projectedSheetStop(stops, 670, 0).position).toBe("closed");
  });
});

describe("sheetSnapMotion", () => {
  it("uses compositor-compatible easing for both snaps and dismissals", () => {
    expect(sheetSnapMotion("full", -300).easing).toMatch(/^cubic-bezier\(/);
    expect(sheetSnapMotion("closed", 450).easing).toMatch(/^cubic-bezier\(/);
  });
});

describe("sheetSpringMotion", () => {
  it("continues the release velocity before reversing toward the selected stop", () => {
    const motion = sheetSpringMotion(stops[1], 390, -1, stops[0].top, stops[2].top)!;
    const [start, next] = motion.samples;
    expect(start).toEqual({ time: 0, top: 390 });
    expect((next.top - start.top) / next.time).toBeCloseTo(-1, 1);
    expect(motion.samples.at(-1)).toEqual({ time: motion.duration, top: 422 });
  });

  it("keeps moving through the middle stop when released there with velocity", () => {
    const motion = sheetSpringMotion(stops[1], 422, 1, stops[0].top, stops[2].top)!;
    expect(motion.samples[1].top).toBeGreaterThan(422);
    expect(motion.samples.at(-1)?.top).toBe(422);
    expect(sheetSpringMotion(stops[1], 422, 0, stops[0].top, stops[2].top)).toBeNull();
  });

  it("carries a flick through full into a small rebound", () => {
    const { samples } = sheetSpringMotion(stops[0], 160, -2, 56, 844)!;
    const peak = Math.min(...samples.map(({ top }) => top));
    expect(peak).toBeLessThan(55);
    expect(peak).toBeGreaterThan(32);
    expect(samples.at(-1)?.top).toBe(56);
  });

  it("returns directly to full when released after a pause above it", () => {
    const { samples } = sheetSpringMotion(stops[0], 44, 0, 56, 844)!;
    expect(samples.slice(1).every(({ top }, i) => top > samples[i].top && top <= 56)).toBe(true);
    expect(samples.at(-1)?.top).toBe(56);
  });

  it("stops at the edge when a fast dismissal reaches it", () => {
    const motion = sheetSpringMotion(stops[2], 805, 3, stops[0].top, stops[2].top)!;
    expect(motion.samples.slice(0, -1).every(({ top }) => top < 844)).toBe(true);
    expect(motion.samples.at(-1)?.top).toBe(844);
    expect(motion.duration).toBeLessThan(100);
  });
});
