import { describe, expect, test } from "bun:test";

import {
  canDismissLocally,
  formatWaitDuration,
  isKaggleRunConfig,
  isUnconfirmedLocalStop,
  normalizeDatasetRef,
  QUEUE_SLOW_MS,
  QUEUE_STUCK_MS,
  queueWaitState,
} from "./kaggle";

describe("dataset references", () => {
  test("accepts owner/slug and lowercases it", () => {
    expect(normalizeDatasetRef(" Zynicide/Wine-Reviews ")).toBe("zynicide/wine-reviews");
  });
  test("accepts a pasted Kaggle dataset link", () => {
    expect(normalizeDatasetRef("https://www.kaggle.com/datasets/zynicide/wine-reviews/?select=a.csv")).toBe(
      "zynicide/wine-reviews",
    );
  });
  test("refuses text that is not a dataset", () => {
    expect(normalizeDatasetRef("wine reviews")).toBeNull();
    expect(normalizeDatasetRef("")).toBeNull();
  });
});

describe("saved last run", () => {
  test("is dropped when a field is missing", () => {
    expect(isKaggleRunConfig({ notebookRef: "a/b", title: "Run" })).toBe(false);
  });
});

describe("stuck queue recovery helpers", () => {
  test("formats wait durations concisely", () => {
    expect(formatWaitDuration(42_000)).toBe("42s");
    expect(formatWaitDuration(125_000)).toBe("2m 05s");
    expect(formatWaitDuration((2 * 3600 + 15 * 60) * 1000)).toBe("2h 15m");
  });

  test("classifies slow and stuck queued jobs", () => {
    const start = 1_000_000;
    expect(queueWaitState({ status: "queued", submittedAt: start }, start + 30_000)).toMatchObject({
      slow: false,
      stuck: false,
      elapsedLabel: "30s",
    });
    expect(
      queueWaitState({ status: "queued", submittedAt: start }, start + QUEUE_SLOW_MS),
    ).toMatchObject({ slow: true, stuck: false, elapsedLabel: "1m 30s" });
    expect(
      queueWaitState({ status: "queued", submittedAt: start }, start + QUEUE_STUCK_MS),
    ).toMatchObject({ slow: true, stuck: true, elapsedLabel: "3m 00s" });
    expect(
      queueWaitState({ status: "running", submittedAt: start }, start + QUEUE_STUCK_MS * 2),
    ).toEqual({ slow: false, stuck: false, elapsedMs: 0, elapsedLabel: "" });
  });

  test("allows local dismiss for cancelRequested and queued runs without sessionId or past slow threshold", () => {
    const start = 1_000_000;
    expect(
      canDismissLocally({ status: "cancelRequested", sessionId: 42, submittedAt: start }, start),
    ).toBe(true);
    expect(
      canDismissLocally({ status: "queued", sessionId: null, submittedAt: start }, start),
    ).toBe(true);
    expect(
      canDismissLocally(
        { status: "queued", sessionId: 42, submittedAt: start },
        start + QUEUE_SLOW_MS,
      ),
    ).toBe(true);
    expect(
      canDismissLocally({ status: "running", sessionId: 42, submittedAt: start }, start),
    ).toBe(false);
  });

  test("flags locally-dismissed runs so users are warned before burning Kaggle's 2 GPU slots", () => {
    expect(
      isUnconfirmedLocalStop({
        status: "cancelAcknowledged",
        cancelMessage: "Marked stopped on this device. Open Kaggle if you need to stop it there.",
      }),
    ).toBe(true);
    expect(
      isUnconfirmedLocalStop({
        status: "cancelAcknowledged",
        cancelMessage:
          "This queued run had no live Kaggle session id yet, so it was dismissed on this device.",
      }),
    ).toBe(true);
    expect(
      isUnconfirmedLocalStop({ status: "cancelAcknowledged", cancelMessage: "Stopped by Kaggle." }),
    ).toBe(false);
    expect(isUnconfirmedLocalStop({ status: "complete", cancelMessage: undefined })).toBe(false);
  });
});
