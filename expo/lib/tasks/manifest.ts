// The record a preset run is made of. The app builds it, the notebook reads it, and both agree on one shape:
// what to make, from which repository, with which parameters, and what the output file is called.
import { isTaskKind, type TaskKind } from "./contract";

export type AspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

export const ASPECT_RATIOS: readonly AspectRatio[] = ["1:1", "16:9", "9:16", "4:3", "3:4"];

export interface ImageParams {
  aspect: AspectRatio;
  /** 1–4 images per run. */
  count: number;
}

export interface VideoParams {
  aspect: AspectRatio;
  /** 2–5 seconds; longer runs cost more GPU time than v1 offers. */
  seconds: number;
}

export interface ChatParams {
  /** Quantization folder inside the GGUF repo, e.g. `UD-IQ3_XXS`; empty means GGUF files at the repo root. */
  quant: string;
  /** Exact GGUF path inside the repo, from a file link; takes precedence over `quant` when set. */
  file?: string;
  /** Token context window passed to llama-server. */
  contextSize: number;
  /** Optional per-session bearer key enforced by llama-server (never logged). */
  apiKey?: string;
}

export type TaskParams = ImageParams | VideoParams | ChatParams;

export interface TaskManifest {
  version: 1;
  task: TaskKind;
  /** The registry id this run came from. */
  preset: string;
  /** The public repository the notebook loads the weights from. */
  repository: string;
  prompt: string;
  params: TaskParams;
  /** The file the notebook writes into /kaggle/working. */
  outputName: string;
}

export const MAX_PROMPT_LENGTH = 2000;
const MAX_REPOSITORY_LENGTH = 120;

export function aspectOf(value: unknown, fallback: AspectRatio = "1:1"): AspectRatio {
  return (ASPECT_RATIOS as readonly unknown[]).includes(value) ? (value as AspectRatio) : fallback;
}

export function imageParams(count: unknown, aspect: unknown): ImageParams {
  const parsed = typeof count === "number" && Number.isFinite(count) ? Math.round(count) : 1;
  return { aspect: aspectOf(aspect), count: Math.min(4, Math.max(1, parsed)) };
}

export function videoParams(seconds: unknown, aspect: unknown): VideoParams {
  const parsed = typeof seconds === "number" && Number.isFinite(seconds) ? Math.round(seconds) : 5;
  return { aspect: aspectOf(aspect, "16:9"), seconds: Math.min(5, Math.max(2, parsed)) };
}

export function chatParams(
  quant: unknown,
  contextSize: unknown,
  apiKey?: string,
  file?: string,
): ChatParams {
  // Empty quant is meaningful (repo-root GGUFs, for a person's own model); the curated chat
  // preset always passes its folder explicitly, so nothing that ran before changes.
  const q = typeof quant === "string" ? quant.trim() : "";
  const ctx =
    typeof contextSize === "number" && Number.isFinite(contextSize)
      ? Math.round(contextSize)
      : 4096;
  const trimmedKey = typeof apiKey === "string" ? apiKey.trim() : "";
  const trimmedFile = typeof file === "string" ? file.trim() : "";
  return {
    quant: q.slice(0, 40),
    contextSize: Math.min(32768, Math.max(1024, ctx)),
    ...(trimmedKey ? { apiKey: trimmedKey.slice(0, 128) } : {}),
    ...(trimmedFile ? { file: trimmedFile.slice(0, 200) } : {}),
  };
}

export function outputNameFor(task: TaskKind): string {
  if (task === "image") return "cloudfree.png";
  if (task === "video") return "cloudfree.mp4";
  return "cloudfree-chat.log";
}

/** A manifest, or null when a field could not be read as itself. Nothing is defaulted in a saved record. */
export function buildManifest(input: {
  task: TaskKind;
  preset: string;
  repository: string;
  prompt: string;
  params: TaskParams;
}): TaskManifest | null {
  const prompt = input.prompt.replace(/\s+$/g, "").slice(0, MAX_PROMPT_LENGTH);
  if (input.task !== "chat" && prompt.trim().length === 0) return null;
  if (input.preset.length === 0 || input.preset.length > 100) return null;
  if (input.repository.length === 0 || input.repository.length > MAX_REPOSITORY_LENGTH) return null;
  if (!isTaskKind(input.task)) return null;
  return {
    version: 1,
    task: input.task,
    preset: input.preset,
    repository: input.repository,
    prompt: input.task === "chat" && prompt.trim().length === 0 ? "Chat server" : prompt,
    params:
      input.task === "image"
        ? imageParams((input.params as ImageParams).count, (input.params as ImageParams).aspect)
        : input.task === "video"
          ? videoParams((input.params as VideoParams).seconds, (input.params as VideoParams).aspect)
          : chatParams(
              (input.params as ChatParams).quant,
              (input.params as ChatParams).contextSize,
              (input.params as ChatParams).apiKey,
              (input.params as ChatParams).file,
            ),
    outputName: outputNameFor(input.task),
  };
}

export function isTaskManifest(value: unknown): value is TaskManifest {
  if (!value || typeof value !== "object") return false;
  const manifest = value as Partial<TaskManifest>;
  if (manifest.version !== 1) return false;
  if (!isTaskKind(manifest.task)) return false;
  if (typeof manifest.preset !== "string" || typeof manifest.repository !== "string") return false;
  if (typeof manifest.prompt !== "string" || typeof manifest.outputName !== "string") return false;
  if (!manifest.params || typeof manifest.params !== "object") return false;
  if (manifest.task === "chat") {
    const params = manifest.params as Partial<ChatParams>;
    return (
      typeof params.quant === "string" &&
      typeof params.contextSize === "number" &&
      (params.file === undefined || typeof params.file === "string")
    );
  }
  const params = manifest.params as Partial<ImageParams & VideoParams>;
  if (typeof params.aspect !== "string") return false;
  return manifest.task === "image"
    ? typeof params.count === "number"
    : typeof params.seconds === "number";
}

/**
 * The manifest as the notebook receives it: base64 of the JSON, so a prompt containing quotes, newlines or
 * backslashes cannot break the generated Python.
 */
export function encodeManifest(manifest: TaskManifest): string {
  return base64Encode(JSON.stringify(manifest));
}

/** UTF-8 bytes of a string, without depending on a browser or Node implementation. */
function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

/** UTF-8 safe base64 for the manifest handed to the notebook. */
function base64Encode(text: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes = utf8Bytes(text);
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const chunk = (a << 16) | (b << 8) | c;
    out += alphabet[(chunk >> 18) & 63];
    out += alphabet[(chunk >> 12) & 63];
    out += index + 1 < bytes.length ? alphabet[(chunk >> 6) & 63] : "=";
    out += index + 2 < bytes.length ? alphabet[chunk & 63] : "=";
  }
  return out;
}
