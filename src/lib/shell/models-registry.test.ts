import { describe, expect, it } from "vitest";

import {
  CUSTOM_CHAT_PRESET_ID,
  customChatPreset,
  describeModel,
  findModel,
  MODEL_PRESETS,
  modelsForTask,
  parseHfModelInput,
} from "../../../expo/lib/models/registry";

describe("the model registry", () => {
  it("lists only the presets this build can run", () => {
    expect(MODEL_PRESETS.map((preset) => preset.id)).toEqual([
      "flux.1-schnell",
      "wan2.1-t2v-1.3b",
      "qwen4-35b-a3b-iq3",
      "muse-glimmer-1.5-30b-q5",
      "gemma-4-31b-it-q6",
      "gemma-4-26b-a4b-it-q8",
      "inkling-2-mini-q8",
      "ornith-1.5-35b-a3b-q5",
      "agnes-3.1-flash-iq3",
    ]);
  });

  it("gives every preset one accelerator, never both", () => {
    for (const preset of MODEL_PRESETS) {
      expect(["gpu", "tpu"]).toContain(preset.accelerator);
    }
  });

  it("keeps a preset experimental until a run has been verified", () => {
    for (const preset of MODEL_PRESETS) {
      expect(preset.status).toBe("experimental");
    }
  });

  it("finds a preset by id, and nothing for an unknown one", () => {
    expect(findModel("flux.1-schnell")?.label).toBe("FLUX.1 schnell");
    expect(findModel("qwen4-35b-a3b-iq3")?.quant).toBe("UD-IQ3_XXS");
    expect(findModel("flux.1-dev")).toBeNull();
    expect(findModel(null)).toBeNull();
  });

  it("filters by task", () => {
    expect(modelsForTask("image").map((preset) => preset.id)).toEqual(["flux.1-schnell"]);
    expect(modelsForTask("video").map((preset) => preset.id)).toEqual(["wan2.1-t2v-1.3b"]);
    expect(modelsForTask("chat").map((preset) => preset.id)).toEqual([
      "qwen4-35b-a3b-iq3",
      "muse-glimmer-1.5-30b-q5",
      "gemma-4-31b-it-q6",
      "gemma-4-26b-a4b-it-q8",
      "inkling-2-mini-q8",
      "ornith-1.5-35b-a3b-q5",
      "agnes-3.1-flash-iq3",
    ]);
  });

  it("describes a preset with its task, accelerator and licence", () => {
    expect(describeModel(MODEL_PRESETS[0]!)).toBe("Image · GPU · Apache-2.0");
    expect(describeModel(MODEL_PRESETS[2]!)).toBe("Chat · GPU · Apache-2.0");
  });
});

describe("parseHfModelInput", () => {
  it("reads a repo page link", () => {
    expect(parseHfModelInput("https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF")).toEqual({
      repository: "unsloth/Qwen4-35B-A3B-GGUF",
    });
  });

  it("ignores repo sub-pages such as tree listings", () => {
    expect(parseHfModelInput("https://huggingface.co/owner/model/tree/main")).toEqual({
      repository: "owner/model",
    });
  });

  it("reads a .gguf file link, keeping its folder", () => {
    expect(
      parseHfModelInput(
        "https://huggingface.co/owner/model/resolve/main/UD-IQ3_XXS/model-00001-of-00002.gguf",
      ),
    ).toEqual({
      repository: "owner/model",
      file: "UD-IQ3_XXS/model-00001-of-00002.gguf",
    });
    expect(
      parseHfModelInput("https://huggingface.co/owner/model/blob/main/model.Q4_K_M.gguf"),
    ).toEqual({ repository: "owner/model", file: "model.Q4_K_M.gguf" });
  });

  it("reads the short hf.co host and scheme-less links", () => {
    expect(parseHfModelInput("hf.co/owner/model")).toEqual({ repository: "owner/model" });
    expect(parseHfModelInput("huggingface.co/owner/model")).toEqual({ repository: "owner/model" });
  });

  it("reads a plain owner/repo, trimming spaces", () => {
    expect(parseHfModelInput("  owner/model  ")).toEqual({ repository: "owner/model" });
  });

  it("rejects anything that is not a repo or GGUF file link", () => {
    expect(parseHfModelInput("")).toBeNull();
    expect(parseHfModelInput("   ")).toBeNull();
    expect(parseHfModelInput("just-a-name")).toBeNull();
    expect(parseHfModelInput("a/b/c")).toBeNull();
    expect(parseHfModelInput("https://example.com/owner/model")).toBeNull();
    expect(parseHfModelInput("https://huggingface.co/only-owner")).toBeNull();
  });

  it("keeps the repository when a file link is not a GGUF", () => {
    expect(parseHfModelInput("https://huggingface.co/owner/model/resolve/main/README.md")).toEqual({
      repository: "owner/model",
    });
  });
});

describe("customChatPreset", () => {
  it("builds a chat preset under the repo slug, outside the registry", () => {
    const preset = customChatPreset("owner/My-Model-GGUF", " UD-IQ3_XXS ");
    expect(preset).toMatchObject({
      id: "My-Model-GGUF",
      label: "My-Model-GGUF",
      taskType: "chat",
      accelerator: "gpu",
      repository: "owner/My-Model-GGUF",
      quant: "UD-IQ3_XXS",
      status: "experimental",
      custom: true,
    });
    expect(findModel(preset.id)).toBeNull();
    expect(MODEL_PRESETS.map((item) => item.id)).not.toContain(preset.id);
    expect(modelsForTask("chat").map((item) => item.id)).not.toContain(preset.id);
  });

  it("omits quant when the folder is left blank (repo-root GGUFs)", () => {
    const preset = customChatPreset("owner/model");
    expect(preset.quant).toBeUndefined();
    expect(preset).not.toHaveProperty("quant");
  });

  it("keeps the picker sentinel out of the registry too", () => {
    expect(findModel(CUSTOM_CHAT_PRESET_ID)).toBeNull();
  });
});

describe("the 30 GB chat presets", () => {
  it("keeps the picker names to the short brand (and size, for the two Gemmas)", () => {
    expect(modelsForTask("chat").map((preset) => preset.label)).toEqual([
      "Qwen4 35B-A3B (IQ3)",
      "Muse",
      "Gemma 31B",
      "Gemma 26B",
      "Inkling",
      "Ornith",
      "Agnes",
    ]);
  });

  it("points each new preset at its verified GGUF repository, quant and root file", () => {
    expect(
      modelsForTask("chat")
        .slice(1)
        .map((preset) => [preset.repository, preset.quant, preset.file ?? null, preset.license]),
    ).toEqual([
      [
        "unsloth/Muse-Glimmer-1.5-30B-GGUF",
        "UD-Q5_K_M",
        "Muse-Glimmer-1.5-30B-UD-Q5_K_M.gguf",
        "Apache-2.0",
      ],
      ["unsloth/gemma-4-31B-it-GGUF", "Q6_K", "gemma-4-31B-it-Q6_K.gguf", "Apache-2.0"],
      ["unsloth/gemma-4-26B-A4B-it-GGUF", "Q8_0", "gemma-4-26B-A4B-it-Q8_0.gguf", "Apache-2.0"],
      ["unsloth/Inkling-2-Mini-GGUF", "UD-Q8_K_XL", "Inkling-2-Mini-UD-Q8_K_XL.gguf", "Apache-2.0"],
      ["ornith-ai/Ornith-1.5-35B-A3B-GGUF", "Q5_K_M", "Ornith-1.5-35B-Q5_K_M.gguf", "MIT"],
      ["Numaro/Agnes-3.1-Flash-NumaroQ-GGUF", "IQ3_S", null, "Apache-2.0"],
    ]);
  });

  it("keeps Qwen4 first, so the default start needs no pick", () => {
    expect(modelsForTask("chat")[0]?.id).toBe("qwen4-35b-a3b-iq3");
    expect(findModel("muse-glimmer-1.5-30b-q5")?.taskType).toBe("chat");
    expect(findModel("ornith-1.5-35b-a3b-q5")?.accelerator).toBe("gpu");
  });
});
