import { describe, expect, it } from "vitest";
import { projectedSheetStop, sheetSnapMotion, type SheetStop } from "../station-sheet-motion";

const stops: SheetStop[] = [
  { position: "full", top: 56 },
  { position: "half", top: 422 },
  { position: "closed", top: 844 },
];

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
    expect(sheetSnapMotion("full", -300, -1).easing).toMatch(/^cubic-bezier\(/);
    expect(sheetSnapMotion("closed", 450, 0).easing).toMatch(/^cubic-bezier\(/);
  });
});
