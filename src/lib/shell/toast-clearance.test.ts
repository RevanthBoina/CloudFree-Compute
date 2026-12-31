import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useClaimedToastClearance, useToastClearance } from "../../../expo/lib/toast-clearance";
import { focusCapture } from "../../test/stubs/expo-router";

// useToastClearance registers its claim from useFocusEffect. The
// expo-router stub (aliased in vitest.config.ts) captures that effect
// so the test can fire focus/blur by hand, the way the real router
// would when a screen gains or loses focus.

beforeEach(() => {
  focusCapture.effect = null;
});

function mountClaim(height: number) {
  const view = renderHook(() => {
    useToastClearance(height);
    return useClaimedToastClearance();
  });
  let cleanup: void | (() => void);
  act(() => {
    cleanup = focusCapture.effect?.();
  });
  return {
    view,
    release: () =>
      act(() => {
        if (typeof cleanup === "function") cleanup();
      }),
  };
}

// Claims live in module state, so this is one sequential story:
// claim low, claim higher, release the higher, release the lower.
describe("useToastClearance", () => {
  it("toasts clear the tallest focused claim and fall back as claims release", () => {
    const low = mountClaim(40);
    expect(low.view.result.current).toBe(40);

    const high = mountClaim(96);
    expect(high.view.result.current).toBe(96);

    high.release();
    expect(low.view.result.current).toBe(40);

    low.release();
    expect(low.view.result.current).toBe(0);

    low.view.unmount();
    high.view.unmount();
  });

  it("ignores zero-height claims", () => {
    const zero = mountClaim(0);
    expect(zero.view.result.current).toBe(0);
    zero.release();
    zero.view.unmount();
  });
});
