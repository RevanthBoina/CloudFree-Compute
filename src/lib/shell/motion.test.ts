import { describe, expect, it } from "vitest";

import { keyboardScrollProps, nearest, project, rubberband, tempo } from "../../../expo/lib/motion";

// motion.ts imports the native gesture/animation stack at module level.
// Those specifiers are aliased to the small stubs in src/test/stubs (see
// vitest.config.ts), which satisfy the import-time surface; the pure
// math under test here is what settles a snap drag.

describe("tempo", () => {
  it("pins the spring durations by travel distance", () => {
    expect(tempo).toEqual({ press: 240, card: 400, screen: 550 });
  });
});

describe("project", () => {
  it("is zero at rest and mirrors negative velocity", () => {
    expect(project(0)).toBe(0);
    expect(project(-1000)).toBeCloseTo(-499, 4);
  });

  it("coasts at UIScrollView deceleration by default", () => {
    // (1000pt/s / 1000) * 0.998 / (1 - 0.998) = 499pt
    expect(project(1000)).toBeCloseTo(499, 4);
  });

  it("honours a custom deceleration rate", () => {
    expect(project(1000, 0.9)).toBeCloseTo(9, 6);
  });
});

describe("rubberband", () => {
  it("is zero at the edge and keeps the overshoot sign", () => {
    expect(rubberband(0, 100)).toBe(0);
    expect(rubberband(-100, 100)).toBeCloseTo(-35.4839, 3);
  });

  it("resists harder the further past the edge, approaching the track size", () => {
    expect(rubberband(100, 100)).toBeCloseTo(35.4839, 3);
    const far = rubberband(100_000, 100);
    expect(far).toBeLessThan(100);
    expect(far).toBeGreaterThan(99);
  });
});

describe("nearest", () => {
  it("returns the closest snap point", () => {
    expect(nearest([0, 100, 200], 130)).toBe(100);
    expect(nearest([0, 100, 200], 190)).toBe(200);
    expect(nearest([42], -1000)).toBe(42);
  });

  it("keeps the first point on a tie", () => {
    expect(nearest([0, 10], 5)).toBe(0);
  });

  it("returns the coast target for an empty point list instead of undefined", () => {
    expect(nearest([], 123)).toBe(123);
  });
});

describe("keyboardScrollProps", () => {
  it("uses iOS interactive dismissal with handled persisted taps", () => {
    expect(keyboardScrollProps).toEqual({
      keyboardDismissMode: "interactive",
      keyboardShouldPersistTaps: "handled",
      automaticallyAdjustKeyboardInsets: true,
    });
  });
});
