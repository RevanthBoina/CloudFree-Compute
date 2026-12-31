import { beforeEach, describe, expect, it, vi } from "vitest";

import { goBackOrHome, openKaggleConnect, openSignIn } from "../../../expo/lib/navigation";
import { router } from "../../test/stubs/expo-router";

// expo-router is aliased to src/test/stubs/expo-router.ts in
// vitest.config.ts; spies are installed fresh per test and restored
// to the stub's defaults in beforeEach.

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("goBackOrHome", () => {
  it("goes back when there is history to go back to", () => {
    vi.spyOn(router, "canGoBack").mockReturnValue(true);
    const back = vi.spyOn(router, "back").mockImplementation(() => undefined);
    const replace = vi.spyOn(router, "replace").mockImplementation(() => undefined);
    goBackOrHome();
    expect(back).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("lands on Home chat when there is no history", () => {
    vi.spyOn(router, "canGoBack").mockReturnValue(false);
    const back = vi.spyOn(router, "back").mockImplementation(() => undefined);
    const replace = vi.spyOn(router, "replace").mockImplementation(() => undefined);
    goBackOrHome();
    expect(replace).toHaveBeenCalledWith("/");
    expect(back).not.toHaveBeenCalled();
  });
});

describe("deep links that return to the caller", () => {
  it("opens Kaggle connect with then=back", () => {
    const push = vi.spyOn(router, "push").mockImplementation(() => undefined);
    openKaggleConnect();
    expect(push).toHaveBeenCalledWith({ pathname: "/kaggle", params: { then: "back" } });
  });

  it("opens sign-in with then=back", () => {
    const push = vi.spyOn(router, "push").mockImplementation(() => undefined);
    openSignIn();
    expect(push).toHaveBeenCalledWith({ pathname: "/account", params: { then: "back" } });
  });
});
