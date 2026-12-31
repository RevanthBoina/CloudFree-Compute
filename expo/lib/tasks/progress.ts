// Reads the stage lines a task notebook prints. The log tail the app already stores is the only source: no
// progress is ever estimated, and a line that cannot be read is ignored rather than guessed at.
import { isTaskStage, type TaskProgress, type TaskStage } from "./contract";

export const STAGE_PREFIX = "EMPTYFACE_STAGE";

const MAX_NOTE_LENGTH = 200;

function percentOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, value));
}

/** The first balanced JSON object in a string, ignoring braces inside quoted text. */
function jsonObjectIn(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** The last complete stage line in a log, or null when the notebook has not printed one yet. */
export function latestProgress(
  log: string | null | undefined,
  at = Date.now(),
): TaskProgress | null {
  if (!log) return null;
  let latest: TaskProgress | null = null;
  let lastEndpoint: string | undefined;
  let lastModel: string | undefined;
  for (const rawLine of log.split("\n")) {
    const line = rawLine.trim();
    const start = line.indexOf(STAGE_PREFIX);
    if (start < 0) continue;
    // A truncated tail is normal: the next poll brings the whole line, and an unreadable one is skipped.
    const parsed = jsonObjectIn(line.slice(start + STAGE_PREFIX.length));
    if (!parsed || typeof parsed !== "object") continue;
    const value = parsed as {
      stage?: unknown;
      percent?: unknown;
      note?: unknown;
      endpoint?: unknown;
      model?: unknown;
    };
    if (!isTaskStage(value.stage)) continue;
    const rawEndpoint = typeof value.endpoint === "string" ? value.endpoint.trim() : "";
    if (rawEndpoint.startsWith("https://")) {
      lastEndpoint = rawEndpoint.replace(/\/+$/, "").slice(0, 300);
    }
    if (typeof value.model === "string" && value.model.trim().length > 0) {
      lastModel = value.model.trim().slice(0, 120);
    }
    latest = {
      stage: value.stage as TaskStage,
      percent: percentOf(value.percent),
      note:
        typeof value.note === "string" && value.note.trim().length > 0
          ? value.note.trim().slice(0, MAX_NOTE_LENGTH)
          : null,
      ...(lastEndpoint ? { endpoint: lastEndpoint } : {}),
      ...(lastModel ? { model: lastModel } : {}),
      at,
    };
  }
  return latest;
}

/** Extracts the HTTPS OpenAI-compatible base URL emitted by a live chat server notebook, if any. */
export function latestEndpoint(
  log: string | null | undefined,
): { endpoint: string; model: string | null } | null {
  const progress = latestProgress(log);
  if (!progress?.endpoint) return null;
  return { endpoint: progress.endpoint, model: progress.model ?? null };
}
