// One search box over what this device actually holds: chats, Kaggle runs, saved files and the model presets.
// Pure and device-local; nothing is queried remotely.
import type { Conversation } from "./conversation";
import { statusLabel, type KaggleJob, type SavedArtifact } from "./kaggle";
import { MODEL_PRESETS, type ModelPreset } from "./models/registry";

export type SearchCategory = "chats" | "tasks" | "files" | "models";

export interface SearchTarget {
  type: SearchCategory;
  id: string;
}

export interface SearchHit {
  id: string;
  category: SearchCategory;
  title: string;
  /** The line under the title: where the match was found, or what the row is. */
  snippet: string | null;
  target: SearchTarget;
  /** Newest first inside a category. */
  at: number;
}

export interface SearchInput {
  conversations: Conversation[];
  jobs: KaggleJob[];
  artifacts: SavedArtifact[];
  models?: readonly ModelPreset[];
}

const CATEGORY_LIMITS: Record<SearchCategory, number> = {
  chats: 12,
  tasks: 8,
  files: 8,
  models: 4,
};

const SNIPPET_LENGTH = 90;

function normalize(value: string): string {
  return value.toLowerCase();
}

/** The text around the first match, on one line, with ellipses where it was cut. */
export function snippetAround(text: string, query: string): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  const at = normalize(flat).indexOf(normalize(query));
  if (at < 0) return null;
  const start = Math.max(0, at - 30);
  const slice = flat.slice(start, start + SNIPPET_LENGTH).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + SNIPPET_LENGTH < flat.length ? "…" : ""}`;
}

/** Where a chat mentions the query, skipping the title that is already on the row. */
function chatSnippet(conversation: Conversation, query: string): string | null {
  const needle = normalize(query);
  for (const message of conversation.messages) {
    if (!normalize(message.content).includes(needle)) continue;
    return snippetAround(message.content, query);
  }
  return null;
}

export function searchAll(input: SearchInput, query: string): SearchHit[] {
  const needle = normalize(query).trim();
  if (needle.length === 0) return [];

  const chats: SearchHit[] = [];
  for (const conversation of input.conversations) {
    const inTitle = normalize(conversation.title).includes(needle);
    const snippet = chatSnippet(conversation, needle);
    if (!inTitle && !snippet) continue;
    chats.push({
      id: `chat-${conversation.id}`,
      category: "chats",
      title: conversation.title,
      snippet,
      target: { type: "chats", id: conversation.id },
      at: conversation.updatedAt,
    });
    if (chats.length >= CATEGORY_LIMITS.chats) break;
  }

  const tasks: SearchHit[] = [];
  for (const job of [...input.jobs].sort((a, b) => b.submittedAt - a.submittedAt)) {
    const haystack = normalize(`${job.title} ${job.notebookRef}`);
    if (!haystack.includes(needle)) continue;
    tasks.push({
      id: `task-${job.jobId}`,
      category: "tasks",
      title: job.title || job.notebookRef,
      snippet: `${statusLabel(job.status).label} · ${job.notebookRef} ${job.versionLabel}`,
      target: { type: "tasks", id: job.jobId },
      at: job.submittedAt,
    });
    if (tasks.length >= CATEGORY_LIMITS.tasks) break;
  }

  const files: SearchHit[] = [];
  for (const artifact of [...input.artifacts].sort((a, b) => b.savedAt - a.savedAt)) {
    if (!normalize(artifact.name).includes(needle)) continue;
    files.push({
      id: `file-${artifact.id}`,
      category: "files",
      title: artifact.name,
      snippet: `${artifact.notebookRef} ${artifact.versionLabel}`,
      target: { type: "files", id: artifact.id },
      at: artifact.savedAt,
    });
    if (files.length >= CATEGORY_LIMITS.files) break;
  }

  const models: SearchHit[] = [];
  for (const preset of input.models ?? MODEL_PRESETS) {
    if (!normalize(`${preset.label} ${preset.id} ${preset.taskType}`).includes(needle)) continue;
    models.push({
      id: `model-${preset.id}`,
      category: "models",
      title: preset.label,
      snippet: `${preset.taskType} · ${preset.accelerator.toUpperCase()} · ${preset.status}`,
      target: { type: "models", id: preset.id },
      // A preset is not an event: it sorts after everything dated, in catalogue order.
      at: 0,
    });
    if (models.length >= CATEGORY_LIMITS.models) break;
  }

  return [...chats, ...tasks, ...files, ...models];
}

/**
 * A lightweight inverted index over the same device-local input as {@link searchAll}: every token of every
 * searchable field maps to the documents that carry it, so the sidebar can search as the person types —
 * prefix by prefix, several words at once — without rescanning every message for every keystroke.
 */
export type SearchField = "title" | "body" | "meta";

export interface SearchPosting {
  id: string;
  category: SearchCategory;
  field: SearchField;
  /** Title matches outrank body matches, which outrank nothing: see FIELD_WEIGHTS. */
  weight: number;
}

interface IndexedDoc {
  /** The hit as it reads before a query: a chat's snippet depends on the word that matched its body. */
  hit: SearchHit;
  conversation: Conversation | null;
}

export interface SearchIndex {
  /** Lowercase token → the postings that carry it. */
  postings: Map<string, SearchPosting[]>;
  docs: Map<string, IndexedDoc>;
}

const FIELD_WEIGHTS: Record<SearchField, number> = { title: 3, meta: 2, body: 1 };

/** Lowercase words split on anything that is not a letter or a digit; empty pieces are dropped. */
function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

export function buildSearchIndex(input: SearchInput): SearchIndex {
  const postings = new Map<string, SearchPosting[]>();
  const docs = new Map<string, IndexedDoc>();

  const add = (
    hit: SearchHit,
    conversation: Conversation | null,
    fields: { field: SearchField; text: string }[],
  ) => {
    docs.set(hit.id, { hit, conversation });
    for (const { field, text } of fields) {
      const weight = FIELD_WEIGHTS[field];
      for (const token of new Set(tokenize(text))) {
        const posting: SearchPosting = { id: hit.id, category: hit.category, field, weight };
        const list = postings.get(token);
        if (list) list.push(posting);
        else postings.set(token, [posting]);
      }
    }
  };

  for (const conversation of input.conversations) {
    add(
      {
        id: `chat-${conversation.id}`,
        category: "chats",
        title: conversation.title,
        snippet: null,
        target: { type: "chats", id: conversation.id },
        at: conversation.updatedAt,
      },
      conversation,
      [
        { field: "title", text: conversation.title },
        { field: "body", text: conversation.messages.map((message) => message.content).join(" ") },
      ],
    );
  }

  for (const job of input.jobs) {
    add(
      {
        id: `task-${job.jobId}`,
        category: "tasks",
        title: job.title || job.notebookRef,
        snippet: `${statusLabel(job.status).label} · ${job.notebookRef} ${job.versionLabel}`,
        target: { type: "tasks", id: job.jobId },
        at: job.submittedAt,
      },
      null,
      [{ field: "title", text: `${job.title} ${job.notebookRef}` }],
    );
  }

  for (const artifact of input.artifacts) {
    add(
      {
        id: `file-${artifact.id}`,
        category: "files",
        title: artifact.name,
        snippet: `${artifact.notebookRef} ${artifact.versionLabel}`,
        target: { type: "files", id: artifact.id },
        at: artifact.savedAt,
      },
      null,
      [{ field: "title", text: artifact.name }],
    );
  }

  for (const preset of input.models ?? MODEL_PRESETS) {
    add(
      {
        id: `model-${preset.id}`,
        category: "models",
        title: preset.label,
        snippet: `${preset.taskType} · ${preset.accelerator.toUpperCase()} · ${preset.status}`,
        target: { type: "models", id: preset.id },
        at: 0,
      },
      null,
      [
        { field: "title", text: preset.label },
        { field: "meta", text: `${preset.id} ${preset.taskType}` },
      ],
    );
  }

  return { postings, docs };
}

/** The first message that carries one of the query words, with the text around it. */
function chatIndexSnippet(conversation: Conversation, queryTokens: string[]): string | null {
  for (const token of queryTokens) {
    for (const message of conversation.messages) {
      if (normalize(message.content).includes(token)) {
        return snippetAround(message.content, token);
      }
    }
  }
  return null;
}

/**
 * Live search over a built index. Every query word must match somewhere in a document (a word matches a
 * token exactly, or as a prefix of it); documents score by their best field per word, titles above bodies,
 * exact tokens above prefixes. Results come back grouped Chats, Tasks, Files, Models, best first inside
 * each group, and a job's status is always the human label, never the raw enum.
 */
export function querySearchIndex(index: SearchIndex, rawQuery: string): SearchHit[] {
  const queryTokens = [...new Set(tokenize(rawQuery))];
  if (queryTokens.length === 0) return [];

  const scores = new Map<string, number>();
  const matched = new Map<string, number>();

  for (const queryToken of queryTokens) {
    const bestForToken = new Map<string, number>();
    for (const [token, list] of index.postings) {
      const exact = token === queryToken;
      if (!exact && !token.startsWith(queryToken)) continue;
      const factor = exact ? 1 : 0.5;
      for (const posting of list) {
        const score = posting.weight * factor;
        if (score > (bestForToken.get(posting.id) ?? 0)) bestForToken.set(posting.id, score);
      }
    }
    for (const [docId, score] of bestForToken) {
      scores.set(docId, (scores.get(docId) ?? 0) + score);
      matched.set(docId, (matched.get(docId) ?? 0) + 1);
    }
  }

  const categories: SearchCategory[] = ["chats", "tasks", "files", "models"];
  const grouped: SearchHit[] = [];

  for (const category of categories) {
    const ranked: { hit: SearchHit; score: number }[] = [];
    for (const [docId, doc] of index.docs) {
      if (doc.hit.category !== category) continue;
      if (matched.get(docId) !== queryTokens.length) continue;
      const hit =
        category === "chats" && doc.conversation
          ? { ...doc.hit, snippet: chatIndexSnippet(doc.conversation, queryTokens) }
          : doc.hit;
      ranked.push({ hit, score: scores.get(docId) ?? 0 });
    }
    ranked.sort((a, b) => b.score - a.score || b.hit.at - a.hit.at);
    grouped.push(...ranked.slice(0, CATEGORY_LIMITS[category]).map((entry) => entry.hit));
  }

  return grouped;
}

export function hitsIn(hits: SearchHit[], category: SearchCategory | "all"): SearchHit[] {
  return category === "all" ? hits : hits.filter((hit) => hit.category === category);
}

export function countFor(hits: SearchHit[], category: SearchCategory): number {
  return hits.filter((hit) => hit.category === category).length;
}
