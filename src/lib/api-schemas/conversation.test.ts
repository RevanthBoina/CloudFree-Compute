import { describe, expect, it } from "vitest";

import { SyncedConversation, SyncedMessage } from "./conversation";

// These schemas are the sync wire contract: what the phone may upload and
// what the backend stores. Bounds here are abuse limits, not decoration.
const message = {
  id: "m1",
  role: "user",
  content: "hello",
  status: "complete",
  createdAt: 1_700_000_000_000,
} as const;

const conversation = {
  id: "c1",
  title: "Chat",
  createdAt: 1,
  updatedAt: 2,
  messages: [message],
} as const;

describe("SyncedMessage", () => {
  it("accepts a valid synced message unchanged", () => {
    expect(SyncedMessage.parse(message)).toEqual(message);
  });

  it("accepts failed but not streaming: sync only carries settled messages", () => {
    expect(SyncedMessage.safeParse({ ...message, status: "failed" }).success).toBe(true);
    expect(SyncedMessage.safeParse({ ...message, status: "streaming" }).success).toBe(false);
  });

  it("rejects roles outside the conversation", () => {
    expect(SyncedMessage.safeParse({ ...message, role: "system" }).success).toBe(false);
  });

  it("bounds the id at 1..64 characters", () => {
    expect(SyncedMessage.safeParse({ ...message, id: "" }).success).toBe(false);
    expect(SyncedMessage.safeParse({ ...message, id: "x".repeat(64) }).success).toBe(true);
    expect(SyncedMessage.safeParse({ ...message, id: "x".repeat(65) }).success).toBe(false);
  });

  it("bounds content and requires integer non-negative epoch times", () => {
    expect(SyncedMessage.safeParse({ ...message, content: "x".repeat(200_001) }).success).toBe(false);
    expect(SyncedMessage.safeParse({ ...message, createdAt: -1 }).success).toBe(false);
    expect(SyncedMessage.safeParse({ ...message, createdAt: 1.5 }).success).toBe(false);
  });
});

describe("SyncedConversation", () => {
  it("accepts a valid synced conversation unchanged", () => {
    expect(SyncedConversation.parse(conversation)).toEqual(conversation);
  });

  it("bounds the title and the message count", () => {
    expect(SyncedConversation.safeParse({ ...conversation, title: "t".repeat(201) }).success).toBe(false);
    const messages = Array.from({ length: 2001 }, (_, i) => ({ ...message, id: `m${i}` }));
    expect(SyncedConversation.safeParse({ ...conversation, messages }).success).toBe(false);
  });

  it("strips unknown fields, keeping device-only fields off the wire", () => {
    // Load-bearing for sync-merge: projectId is stripped here, which is why
    // the device copy of the filing has to be carried over locally.
    const parsed = SyncedConversation.parse({ ...conversation, projectId: "p1" });
    expect(parsed).not.toHaveProperty("projectId");
  });
});
