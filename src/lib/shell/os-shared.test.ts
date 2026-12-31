import { describe, expect, it } from "vitest";

import {
  deliverAction,
  isPublishedRoute,
  onOSAction,
  rememberPublished,
} from "../../../expo/lib/os/os.shared";
import type { OSActionHandler } from "../../../expo/lib/os/os.types";

// os.shared keeps module-level state (published routes, waiting actions,
// handlers), so these suites run as one sequential story rather than
// independent cases. The published-promise resolves on first remember,
// which is also why isPublishedRoute is never awaited before that here.

const recorder = () => {
  const calls: Array<{ id: string; source: string; value: boolean | undefined }> = [];
  const handler: OSActionHandler = (id, context) => {
    calls.push({ id, source: context.source, value: context.value });
  };
  return { calls, handler };
};

describe("published OS routes", () => {
  it("publishes quick-action and open-control routes, nothing else", async () => {
    rememberPublished({
      quickActions: [{ id: "new", title: "New chat", symbol: "house", route: "/chat" }],
      controls: { open: { title: "Open", symbol: "house", route: "/open" } },
    });
    await expect(isPublishedRoute("/chat")).resolves.toBe(true);
    await expect(isPublishedRoute("/open")).resolves.toBe(true);
    await expect(isPublishedRoute("/settings")).resolves.toBe(false);
  });

  it("replaces the published set when remembered again", async () => {
    rememberPublished({
      quickActions: [{ id: "only", title: "Only", symbol: "house", route: "/only" }],
    });
    await expect(isPublishedRoute("/chat")).resolves.toBe(false);
    await expect(isPublishedRoute("/only")).resolves.toBe(true);
  });
});

describe("action delivery", () => {
  it("queues actions delivered before a handler registers, then flushes them", () => {
    const { calls, handler } = recorder();
    deliverAction({ kind: "action", id: "queued-1", source: "control", value: true });

    const off = onOSAction(handler);
    expect(calls).toEqual([{ id: "queued-1", source: "control", value: true }]);
    off();
  });

  it("delivers live actions only until unsubscribed, then queues again", () => {
    const first = recorder();
    const off = onOSAction(first.handler);

    deliverAction({ kind: "action", id: "live-1", source: "quickAction" });
    expect(first.calls).toEqual([{ id: "live-1", source: "quickAction", value: undefined }]);

    off();
    deliverAction({ kind: "action", id: "live-2", source: "quickAction" });
    expect(first.calls).toHaveLength(1);

    // A cold-start action delivered with nobody listening is not lost:
    // the next handler to register receives it.
    const second = recorder();
    onOSAction(second.handler)();
    expect(second.calls).toEqual([{ id: "live-2", source: "quickAction", value: undefined }]);
  });
});
