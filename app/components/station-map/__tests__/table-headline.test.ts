import { describe, expect, it } from "vitest";
import { withHeadline } from "../StationHistoryTable";

const column = (key: string, headline = true) => ({
  key,
  label: key,
  headline,
  has: () => true,
  render: () => null,
  widest: "88.8",
});
const group = (...columns: ReturnType<typeof column>[]) => ({
  key: "period",
  label: "Period",
  unit: "s",
  tint: "pink",
  columns,
});

describe("withHeadline", () => {
  it("puts the first headline column the station reports in a bold pill", () => {
    const columns = withHeadline(group(column("mean"), column("peak"))).columns;
    expect(columns[0]).toMatchObject({ key: "mean", pill: "pink", bold: true });
    expect(columns[1]).not.toHaveProperty("pill");
  });

  it("skips columns that can't be the headline, like directions", () => {
    const columns = withHeadline(group(column("dir", false), column("sig"))).columns;
    expect(columns[0]).not.toHaveProperty("pill");
    expect(columns[1]).toMatchObject({ key: "sig", pill: "pink", bold: true });
  });

  it("leaves a group with no headline columns plain", () => {
    const columns = withHeadline(group(column("air", false))).columns;
    expect(columns[0]).not.toHaveProperty("pill");
  });
});
