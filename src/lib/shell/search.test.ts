import { describe, expect, it } from "vitest";

import type { Conversation } from "../../../expo/lib/conversation";
import type { KaggleJob, SavedArtifact } from "../../../expo/lib/kaggle";
import {
  buildSearchIndex,
  countFor,
  hitsIn,
  querySearchIndex,
  searchAll,
  snippetAround,
  type SearchCategory,
} from "../../../expo/lib/search";

const conversation = (
  id: string,
  title: string,
  body: string,
  updatedAt: number,
): Conversation => ({
  id,
  title,
  createdAt: 1,
  updatedAt,
  messages: [{ id: `${id}-m`, role: "user", content: body, status: "complete", createdAt: 1 }],
});

const job = (jobId: string, title: string, submittedAt: number): KaggleJob => ({
  jobId,
  username: "someone",
  notebookRef: "someone/flux-run",
  notebookUrl: "https://www.kaggle.com/code/someone/flux-run",
  title,
  versionLabel: "v1",
  versionNumber: 1,
  status: "complete",
  failureMessage: null,
  submittedAt,
  completedAt: submittedAt + 10,
  sessionId: null,
  lastCheckedAt: submittedAt,
});

const artifact = (id: string, name: string, savedAt: number): SavedArtifact => ({
  id,
  jobId: "job-1",
  notebookRef: "someone/flux-run",
  versionLabel: "v1",
  name,
  uri: `file:///saved/${name}`,
  bytes: 1024,
  savedAt,
});

const input = {
  conversations: [
    conversation("c1", "Neon rooftop", "a wide shot of a neon rooftop at night", 30),
    conversation("c2", "Budget notes", "the pipeline breakeven is next quarter", 20),
  ],
  jobs: [job("j1", "Neon test run", 10), job("j2", "Other run", 5)],
  artifacts: [artifact("a1", "neon-frame.png", 8), artifact("a2", "notes.txt", 4)],
};

describe("searching this device", () => {
  it("returns nothing for an empty or blank query", () => {
    expect(searchAll(input, "")).toEqual([]);
    expect(searchAll(input, "   ")).toEqual([]);
  });

  it("finds a chat by its title and another by a word inside it", () => {
    const titles = searchAll(input, "neon").map((hit) => hit.title);
    expect(titles).toContain("Neon rooftop");
    expect(titles).toContain("Neon test run");
    expect(titles).toContain("neon-frame.png");
  });

  it("matches text inside a message, with a snippet around it", () => {
    const hit = searchAll(input, "breakeven").find((item) => item.category === "chats");
    expect(hit?.title).toBe("Budget notes");
    expect(hit?.snippet).toContain("breakeven");
  });

  it("targets what a hit opens", () => {
    const hits = searchAll(input, "neon");
    expect(hits.find((hit) => hit.category === "tasks")?.target).toEqual({
      type: "tasks",
      id: "j1",
    });
    expect(hits.find((hit) => hit.category === "files")?.target.type).toBe("files");
  });

  it("searches the preset catalogue too", () => {
    const hits = searchAll(input, "wan");
    expect(hits.map((hit) => hit.category)).toEqual(["models"]);
  });

  it("filters and counts by category", () => {
    const hits = searchAll(input, "neon");
    const files = hitsIn(hits, "files");
    expect(files).toHaveLength(1);
    expect(countFor(hits, "files")).toBe(1);
    expect(hitsIn(hits, "all")).toBe(hits);
  });
});

describe("snippets", () => {
  it("returns null when the text does not match", () => {
    expect(snippetAround("nothing here", "neon")).toBeNull();
  });

  it("collapses newlines and marks text it cut", () => {
    const text = `${"a".repeat(60)} neon ${"b".repeat(60)}`;
    const snippet = snippetAround(text, "neon");
    expect(snippet?.includes("\n")).toBe(false);
    expect(snippet?.startsWith("…")).toBe(true);
    expect(snippet?.endsWith("…")).toBe(true);
  });
});

describe("the inverted index", () => {
  const index = buildSearchIndex(input);

  it("matches a prefix of a word, the way typing does, with the body snippet around it", () => {
    const hits = querySearchIndex(index, "neo");
    expect(hits.map((hit) => hit.title)).toContain("Neon rooftop");
    const body = querySearchIndex(index, "brea");
    expect(body[0]?.title).toBe("Budget notes");
    expect(body[0]?.snippet).toContain("breakeven");
  });

  it("ranks a title match above a body match inside Chats", () => {
    const hits = querySearchIndex(
      buildSearchIndex({
        conversations: [
          conversation("body-first", "Weekly digest", "neon appears only in this body", 99),
          conversation("title-hit", "Neon nights", "nothing relevant", 1),
        ],
        jobs: [],
        artifacts: [],
      }),
      "neon",
    );
    expect(hits.map((hit) => hit.title)).toEqual(["Neon nights", "Weekly digest"]);
  });

  it("requires every word of a multi-word query to match somewhere in the document", () => {
    const hits = querySearchIndex(index, "neon rooftop");
    expect(hits.map((hit) => hit.title)).toContain("Neon rooftop");
    expect(hits.map((hit) => hit.title)).not.toContain("Neon test run");
    expect(hits.map((hit) => hit.title)).not.toContain("neon-frame.png");
  });

  it("groups results Chats, Tasks, Files, Models in that order", () => {
    const hits = querySearchIndex(index, "neon");
    const order: SearchCategory[] = ["chats", "tasks", "files", "models"];
    const seen = [...new Set(hits.map((hit) => hit.category))];
    expect(seen).toEqual(order.filter((category) => seen.includes(category)));
    expect(hits.find((hit) => hit.category === "tasks")?.target).toEqual({
      type: "tasks",
      id: "j1",
    });
  });

  it("never shows a job's raw status enum, in the index or the plain search", () => {
    const stopped = { ...job("j9", "Neon test run", 50), status: "cancelRequested" as const };
    const indexed = querySearchIndex(
      buildSearchIndex({ conversations: [], jobs: [stopped], artifacts: [] }),
      "neon",
    );
    expect(indexed[0]?.snippet).toContain("Cancel requested");
    expect(indexed[0]?.snippet).not.toContain("cancelRequested");
    const plain = searchAll({ conversations: [], jobs: [stopped], artifacts: [] }, "neon");
    expect(plain[0]?.snippet).toContain("Cancel requested");
    expect(plain[0]?.snippet).not.toContain("cancelRequested");
  });

  it("returns nothing for a blank query", () => {
    expect(querySearchIndex(index, "")).toEqual([]);
    expect(querySearchIndex(index, "   ")).toEqual([]);
  });
});

describe("snippetAround windows", () => {
  it("has no leading ellipsis when the match starts the text", () => {
    const snippet = snippetAround(`neon ${"b".repeat(200)}`, "neon");
    expect(snippet).toBe(`neon ${"b".repeat(85)}…`);
  });

  it("has no trailing ellipsis when the match ends the text", () => {
    const snippet = snippetAround(`${"a".repeat(50)} neon`, "neon");
    expect(snippet).toBe(`…${"a".repeat(29)} neon`);
  });

  it("returns the whole text when it fits the window, case-insensitively", () => {
    expect(snippetAround("hello neon world", "NEON")).toBe("hello neon world");
  });

  it("returns null for blank text", () => {
    expect(snippetAround("   \n  ", "neon")).toBeNull();
  });
});

describe("searchAll limits and defaults", () => {
  it("returns nothing for a blank query even with matching data", () => {
    const input = { conversations: [conversation("c1", "Neon", "neon body", 1)], jobs: [], artifacts: [] };
    expect(searchAll(input, "")).toEqual([]);
    expect(searchAll(input, "   ")).toEqual([]);
  });

  it("caps chats at twelve, in input order", () => {
    const conversations = Array.from({ length: 15 }, (_, i) =>
      conversation(`c${i}`, `Neon ${i}`, "body", 100 + i),
    );
    const hits = searchAll({ conversations, jobs: [], artifacts: [] }, "neon").filter(
      (hit) => hit.category === "chats",
    );
    expect(hits).toHaveLength(12);
    expect(hits[0]?.title).toBe("Neon 0");
    expect(hits[11]?.title).toBe("Neon 11");
  });

  it("shows a leading ellipsis for a deep message match", () => {
    const content = `${"x".repeat(60)} needle`;
    const hits = searchAll(
      { conversations: [conversation("deep", "Other title", content, 1)], jobs: [], artifacts: [] },
      "needle",
    );
    expect(hits[0]?.snippet).toBe(snippetAround(content, "needle"));
    expect(hits[0]?.snippet?.startsWith("…")).toBe(true);
  });

  it("searches the default preset catalogue when models are omitted", () => {
    const hits = searchAll({ conversations: [], jobs: [], artifacts: [] }, "flux");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.category === "models")).toBe(true);
    expect(hits.every((hit) => hit.id.startsWith("model-"))).toBe(true);
  });
});

describe("hitsIn and countFor", () => {
  const hits = searchAll(
    {
      conversations: [conversation("c1", "Neon chat", "neon body", 100)],
      jobs: [job("j1", "Neon run", 50)],
      artifacts: [],
    },
    "neon",
  );

  it("counts hits per category, including zero", () => {
    expect(countFor(hits, "chats")).toBe(1);
    expect(countFor(hits, "tasks")).toBe(1);
    expect(countFor(hits, "models")).toBe(0);
  });

  it("returns everything for all and only the category otherwise", () => {
    expect(hitsIn(hits, "all")).toEqual(hits);
    expect(hitsIn(hits, "tasks").map((hit) => hit.id)).toEqual(["task-j1"]);
    expect(hitsIn(hits, "files")).toEqual([]);
  });
});
