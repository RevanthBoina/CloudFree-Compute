import { describe, expect, it } from "vitest";

import { useComposerClearance } from "../../../expo/lib/layout";

// On web there is no safe-area inset to reserve, so this clearance is the
// only breathing room above the composer overlay. It must never regress
// to 0, which left the last row flush with the bottom edge (see layout.ts).
describe("useComposerClearance", () => {
  it("reserves the constant bottom clearance", () => {
    expect(useComposerClearance()).toBe(32);
  });
});
