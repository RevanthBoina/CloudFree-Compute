import { describe, expect, it } from "vitest";

import { innerRadius, radius } from "../../../expo/lib/radius";

// expo/lib/radius.ts is the contract tailwind.config maps to
// rounded-control / -card / -hero; changing a token here without the
// config (or the reverse) would silently retune every control.
describe("radius tokens", () => {
  it("pins the corner radii the theme maps to Tailwind classes", () => {
    expect(radius).toEqual({ control: 12, card: 22, hero: 28 });
  });
});

describe("innerRadius", () => {
  it("insets a corner concentrically", () => {
    expect(innerRadius(22, 10)).toBe(12);
    expect(innerRadius(28, 4)).toBe(24);
  });

  it("leaves the radius alone when there is no inset", () => {
    expect(innerRadius(12, 0)).toBe(12);
  });

  it("never goes negative when the inset meets or passes the radius", () => {
    expect(innerRadius(12, 12)).toBe(0);
    expect(innerRadius(12, 20)).toBe(0);
  });
});
