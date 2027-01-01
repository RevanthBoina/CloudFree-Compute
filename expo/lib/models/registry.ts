// The one place model names live. v1 lists only the presets a run can actually be started from; anything the
// reference image shows beyond these is left out rather than advertised and then refused.

export type ModelTaskType = "image" | "video" | "chat";

export type ModelStatus =
  /* Never produced a verified run from this app yet: the UI says so instead of implying it is proven. */
  | "experimental"
  /* A run of this preset has been checked end to end. */
  | "verified";

export interface ModelPreset {
  id: string;
  label: string;
  taskType: ModelTaskType;
  /** One accelerator per run, never both. */
  accelerator: "gpu" | "tpu";
  /** The public repository the notebook loads the weights from. */
  repository: string;
  /** Optional quantization folder inside the repository (used by GGUF chat presets). */
  quant?: string;
  /** Optional exact GGUF file path at the repo root (or inside a subfolder) when the repo has no quant folder. */
  file?: string;
  /** True for a preset built from the person's own HuggingFace link; never stored in MODEL_PRESETS. */
  custom?: boolean;
  license: string;
  status: ModelStatus;
}

export const MODEL_PRESETS: readonly ModelPreset[] = [
  {
    id: "flux.1-schnell",
    label: "FLUX.1 schnell",
    taskType: "image",
    accelerator: "gpu",
    repository: "black-forest-labs/FLUX.1-schnell",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "wan2.1-t2v-1.3b",
    label: "Wan 2.1 T2V 1.3B",
    taskType: "video",
    accelerator: "gpu",
    repository: "Wan-AI/Wan2.1-T2V-1.3B",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "qwen4-35b-a3b-iq3",
    label: "Qwen4 35B-A3B (IQ3)",
    taskType: "chat",
    accelerator: "gpu",
    repository: "unsloth/Qwen4-35B-A3B-GGUF",
    quant: "UD-IQ3_XXS",
    license: "Apache-2.0",
    status: "experimental",
  },
  // Chat presets sized for a Kaggle 2× T4 GPU quota (30 GiB VRAM). Labels stay to the short name the
  // picker shows; `file` targets the single root-level GGUF when the repo has no quant subfolder.
  {
    id: "muse-glimmer-1.5-30b-q5",
    label: "Muse",
    taskType: "chat",
    accelerator: "gpu",
    repository: "unsloth/Muse-Glimmer-1.5-30B-GGUF",
    quant: "UD-Q5_K_M",
    file: "Muse-Glimmer-1.5-30B-UD-Q5_K_M.gguf",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "gemma-4-31b-it-q6",
    label: "Gemma 31B",
    taskType: "chat",
    accelerator: "gpu",
    repository: "unsloth/gemma-4-31B-it-GGUF",
    quant: "Q6_K",
    file: "gemma-4-31B-it-Q6_K.gguf",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "gemma-4-26b-a4b-it-q8",
    label: "Gemma 26B",
    taskType: "chat",
    accelerator: "gpu",
    repository: "unsloth/gemma-4-26B-A4B-it-GGUF",
    quant: "Q8_0",
    file: "gemma-4-26B-A4B-it-Q8_0.gguf",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "inkling-2-mini-q8",
    label: "Inkling",
    taskType: "chat",
    accelerator: "gpu",
    repository: "unsloth/Inkling-2-Mini-GGUF",
    quant: "UD-Q8_K_XL",
    file: "Inkling-2-Mini-UD-Q8_K_XL.gguf",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "ornith-1.5-35b-a3b-q5",
    label: "Ornith",
    taskType: "chat",
    accelerator: "gpu",
    repository: "ornith-ai/Ornith-1.5-35B-A3B-GGUF",
    quant: "Q5_K_M",
    file: "Ornith-1.5-35B-Q5_K_M.gguf",
    license: "MIT",
    status: "experimental",
  },
  {
    // Agnes-AI/Agnes-3.1-Flash itself ships only BF16 safetensors (~127 GB, custom architecture),
    // which llama-server cannot load. This is the same model as a GGUF: the IQ3_S folder's first
    // shard is the ~18.8 GB GPU weights; the second shard is the per-layer embedding table the
    // runner already keeps in CPU RAM (-ot per_layer_token_embd=CPU).
    id: "agnes-3.1-flash-iq3",
    label: "Agnes",
    taskType: "chat",
    accelerator: "gpu",
    repository: "Numaro/Agnes-3.1-Flash-NumaroQ-GGUF",
    quant: "IQ3_S",
    license: "Apache-2.0",
    status: "experimental",
  },
] as const;

export function findModel(id: string | null | undefined): ModelPreset | null {
  if (!id) return null;
  return MODEL_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Presets that can run a given task; the picker and the Models screen both read this. */
export function modelsForTask(taskType: ModelTaskType): ModelPreset[] {
  return MODEL_PRESETS.filter((preset) => preset.taskType === taskType);
}

/**
 * The id the preset picker uses for the person's own model. It is a screen selection only:
 * the run itself is recorded under the custom preset's own id (see customChatPreset below),
 * and findModel still resolves nothing for it.
 */
export const CUSTOM_CHAT_PRESET_ID = "custom-gguf-chat";

export interface HfModelInput {
  repository: string;
  /** Exact GGUF path inside the repository, when the link pointed at a file instead of a repo page. */
  file?: string;
}

const HF_ID_PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Reads what a person pastes for "run my own model": a HuggingFace repo page link, a .gguf file
 * link (…/resolve/…/file.gguf or …/blob/…/file.gguf), the short hf.co host, or a plain
 * owner/repo. Anything else is null so the screen can say so instead of guessing.
 */
export function parseHfModelInput(value: string): HfModelInput | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed) || /^(www\.)?(huggingface\.co|hf\.co)\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    if (host !== "huggingface.co" && host !== "www.huggingface.co" && host !== "hf.co") return null;
    const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
    const [owner, repo, ...rest] = segments;
    if (!owner || !repo || !HF_ID_PART.test(owner) || !HF_ID_PART.test(repo)) return null;
    const repository = `${owner}/${repo}`;
    if ((rest[0] === "resolve" || rest[0] === "blob") && rest.length > 2) {
      const file = rest.slice(2).join("/");
      if (/\.gguf$/i.test(file)) return { repository, file };
    }
    return { repository };
  }

  const parts = trimmed.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts as [string, string];
  if (!HF_ID_PART.test(owner) || !HF_ID_PART.test(repo)) return null;
  return { repository: `${owner}/${repo}` };
}

/**
 * A chat preset for the person's own GGUF repository, shaped exactly like a registry preset so the
 * manifest, notebook and auto-connect path stay the one path Qwen4 already proved. It is built for
 * one run and never added to MODEL_PRESETS; its id (the repo slug) becomes the llama-server alias
 * the chat box connects under.
 */
export function customChatPreset(repository: string, quant?: string): ModelPreset {
  const slug = (repository.split("/").pop() ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const trimmedQuant = quant?.trim() ?? "";
  return {
    id: slug || CUSTOM_CHAT_PRESET_ID,
    label: slug || "Your own GGUF model",
    taskType: "chat",
    accelerator: "gpu",
    repository,
    ...(trimmedQuant ? { quant: trimmedQuant } : {}),
    license: "See model card",
    status: "experimental",
    custom: true,
  };
}

/** What a row says under the name: the task and the accelerator it needs. */
export function describeModel(preset: ModelPreset): string {
  const task =
    preset.taskType === "image" ? "Image" : preset.taskType === "video" ? "Video" : "Chat";
  return `${task} · ${preset.accelerator.toUpperCase()} · ${preset.license}`;
}
