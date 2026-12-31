import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isChatEvent,
  makeChatEvent,
  makeLocalId,
  titleForPrompt,
} from "../../../expo/lib/conversation";

describe("titleForPrompt", () => {
  it("keeps a short prompt as the title", () => {
    expect(titleForPrompt("hello world")).toBe("hello world");
  });

  it("collapses whitespace runs and trims the ends", () => {
    expect(titleForPrompt("  hello \n\t  world  ")).toBe("hello world");
  });

  it("returns empty for empty or whitespace-only prompts", () => {
    expect(titleForPrompt("")).toBe("");
    expect(titleForPrompt("   \n ")).toBe("");
  });

  it("leaves a 42-character title untouched and truncates at 43", () => {
    expect(titleForPrompt("a".repeat(42))).toBe("a".repeat(42));
    const truncated = titleForPrompt("a".repeat(43));
    expect(truncated).toBe(`${"a".repeat(39)}…`);
    expect(truncated).toHaveLength(40);
  });

  it("truncates long multi-word prompts on a character boundary", () => {
    const truncated = titleForPrompt("word ".repeat(20).trim());
    expect(truncated.endsWith("…")).toBe(true);
    expect(truncated).toHaveLength(40);
  });
});

describe("makeLocalId", () => {
  it("is a time prefix and a random suffix, both base36", () => {
    expect(makeLocalId()).toMatch(/^[0-9a-z]+-[0-9a-z]*$/);
  });

  it("does not collide across many ids minted in the same millisecond", () => {
    const ids = new Set(Array.from({ length: 2000 }, () => makeLocalId()));
    expect(ids.size).toBe(2000);
  });
});

describe("isChatEvent", () => {
  const valid = { id: "e1", title: "Ran a command", tone: "info", at: 42 };

  it("accepts a minimal card and one with detail and href", () => {
    expect(isChatEvent(valid)).toBe(true);
    expect(isChatEvent({ ...valid, detail: "output", href: "/kaggle-job?jobId=1" })).toBe(true);
  });

  it("accepts every tone the chat renders", () => {
    for (const tone of ["info", "success", "warning", "error"]) {
      expect(isChatEvent({ ...valid, tone })).toBe(true);
    }
  });

  it("rejects cards whose fields do not read back as themselves", () => {
    expect(isChatEvent({ ...valid, id: 7 })).toBe(false);
    expect(isChatEvent({ ...valid, title: undefined })).toBe(false);
    expect(isChatEvent({ ...valid, at: "42" })).toBe(false);
    expect(isChatEvent({ ...valid, tone: "notice" })).toBe(false);
    expect(isChatEvent({ ...valid, detail: 42 })).toBe(false);
    expect(isChatEvent({ ...valid, detail: null })).toBe(false);
    expect(isChatEvent({ ...valid, href: null })).toBe(false);
    expect(isChatEvent({})).toBe(false);
  });

  it("rejects non-objects and arrays", () => {
    expect(isChatEvent(null)).toBe(false);
    expect(isChatEvent(undefined)).toBe(false);
    expect(isChatEvent("event")).toBe(false);
    expect(isChatEvent([valid])).toBe(false);
  });
});

describe("makeChatEvent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stamps a fresh id and the current time, keeping the event fields", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const event = makeChatEvent({ tone: "success", title: "Saved", detail: "shot.png" });
    expect(event.at).toBe(1_700_000_000_000);
    expect(event.id).toMatch(/^[0-9a-z]+-[0-9a-z]*$/);
    expect(event.tone).toBe("success");
    expect(event.title).toBe("Saved");
    expect(event.detail).toBe("shot.png");
  });

  it("mints a different id per call", () => {
    const a = makeChatEvent({ tone: "info", title: "One" });
    const b = makeChatEvent({ tone: "info", title: "One" });
    expect(a.id).not.toBe(b.id);
  });
});
