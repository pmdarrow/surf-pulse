import { describe, expect, it } from "vitest";
import { PULL_THRESHOLD, pullDistance, spokeOpacity } from "../PullToRefresh";

describe("pullDistance", () => {
  const height = 874;

  it("moves the page less the further the finger goes", () => {
    const first = pullDistance(100, height);
    const second = pullDistance(200, height) - first;
    expect(first).toBeLessThan(100);
    expect(second).toBeLessThan(first);
  });

  it("matches Safari, which moves the page about 167 points for a 300 point pull", () => {
    expect(pullDistance(300, height)).toBeCloseTo(167, -1);
  });

  it("needs a long pull to start refreshing", () => {
    expect(pullDistance(280, height)).toBeLessThan(PULL_THRESHOLD);
    expect(pullDistance(340, height)).toBeGreaterThan(PULL_THRESHOLD);
  });

  it("never moves the page as far as the screen is tall", () => {
    expect(pullDistance(100_000, height)).toBeLessThan(height);
  });

  it("ignores the finger moving back above where it started", () => {
    expect(pullDistance(-30, height)).toBe(0);
  });
});

describe("spokeOpacity", () => {
  it("shows nothing until the page has come down a little", () => {
    expect(spokeOpacity(0, 30)).toBe(0);
  });

  it("shows the top spoke first, then the others clockwise", () => {
    expect(spokeOpacity(0, 60)).toBeGreaterThan(0);
    expect(spokeOpacity(1, 60)).toBe(0);
    expect(spokeOpacity(1, 90)).toBeGreaterThan(0);
    expect(spokeOpacity(7, 120)).toBe(0);
  });

  it("darkens as the pull goes on, fully dark before it refreshes", () => {
    expect(spokeOpacity(0, 60)).toBeLessThan(spokeOpacity(0, 120));
    for (let i = 0; i < 8; i++) expect(spokeOpacity(i, PULL_THRESHOLD)).toBe(1);
  });
});
