import { describe, expect, it } from "vitest";

import {
  aspectOf,
  buildManifest,
  chatParams,
  encodeManifest,
  imageParams,
  isTaskManifest,
  outputNameFor,
  videoParams,
} from "../../../expo/lib/tasks/manifest";
import { presetNotebook } from "../../../expo/lib/tasks/runner";

const imageManifest = () =>
  buildManifest({
    task: "image",
    preset: "flux.1-schnell",
    repository: "black-forest-labs/FLUX.1-schnell",
    prompt: "a neon rooftop at night",
    params: imageParams(2, "16:9"),
  });

describe("building a manifest", () => {
  it("keeps what the run needs and names its output", () => {
    const manifest = imageManifest();
    expect(manifest?.outputName).toBe("cloudfree.png");
    expect(manifest?.params).toEqual({ aspect: "16:9", count: 2 });
    expect(outputNameFor("video")).toBe("cloudfree.mp4");
  });

  it("refuses a run with nothing to make", () => {
    expect(
      buildManifest({
        task: "image",
        preset: "flux.1-schnell",
        repository: "black-forest-labs/FLUX.1-schnell",
        prompt: "   ",
        params: imageParams(1, "1:1"),
      }),
    ).toBeNull();
  });

  it("clamps the parameters the form offers", () => {
    expect(imageParams(99, "wide")).toEqual({ aspect: "1:1", count: 4 });
    expect(imageParams(0, "9:16")).toEqual({ aspect: "9:16", count: 1 });
    expect(videoParams(30, "1:1")).toEqual({ aspect: "1:1", seconds: 5 });
    expect(videoParams(1, "nonsense")).toEqual({ aspect: "16:9", seconds: 2 });
    expect(aspectOf("4:3")).toBe("4:3");
  });

  it("validates a manifest it holds", () => {
    expect(isTaskManifest(imageManifest())).toBe(true);
    expect(isTaskManifest({ ...imageManifest(), version: 2 })).toBe(false);
    expect(isTaskManifest({ ...imageManifest(), params: null })).toBe(false);
  });
});

describe("handing the manifest to the notebook", () => {
  it("encodes as base64 so a prompt cannot break the Python", () => {
    const manifest = buildManifest({
      task: "image",
      preset: "flux.1-schnell",
      repository: "black-forest-labs/FLUX.1-schnell",
      prompt: 'quote " and backslash \\ and a newline\nand émoji 🎬',
      params: imageParams(1, "1:1"),
    })!;
    const encoded = encodeManifest(manifest);
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+=*$/);
    const decoded = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    expect(decoded.prompt).toBe(manifest.prompt);
  });

  it("generates a notebook that reports stages and writes the output", () => {
    const code = presetNotebook(imageManifest()!);
    expect(code).toContain("EMPTYFACE_STAGE");
    expect(code).toContain('stage("preparing"');
    expect(code).toContain('stage("ready", 100');
    expect(code).toContain("os.path.join(OUT_DIR, name)");
    expect(code).toContain("width=1024");
    expect(code).toContain("height=576");
    expect(code).toContain('MANIFEST["prompt"]');
  });

  it("generates a video notebook with the frame count it was asked for", () => {
    const manifest = buildManifest({
      task: "video",
      preset: "wan2.1-t2v-1.3b",
      repository: "Wan-AI/Wan2.1-T2V-1.3B",
      prompt: "waves at dusk",
      params: videoParams(4, "9:16"),
    })!;
    const code = presetNotebook(manifest);
    expect(code).toContain("frames = 65");
    expect(code).toContain("export_to_video");
    expect(code).toContain("cloudfree.mp4");
  });

  it("generates a chat llama-server notebook for Qwen4 UD-IQ3_XXS with no HF token", async () => {
    const { chatParams } = await import("../../../expo/lib/tasks/manifest");
    const manifest = buildManifest({
      task: "chat",
      preset: "qwen4-35b-a3b-iq3",
      repository: "unsloth/Qwen4-35B-A3B-GGUF",
      prompt: "",
      params: chatParams("UD-IQ3_XXS", 4096, "cfk_testtoken"),
    })!;
    expect(manifest).not.toBeNull();
    expect(manifest.outputName).toBe("cloudfree-chat.log");
    expect(isTaskManifest(manifest)).toBe(true);
    const code = presetNotebook(manifest);
    expect(code).toContain("llama-server");
    expect(code).toContain("per_layer_token_embd=CPU");
    expect(code).toContain("cloudflared");
    expect(code).toContain("snapshot_download");
    expect(code).toContain("EMPTYFACE_STAGE");
    // The session bearer key travels inside the base64 manifest, never as a plaintext print.
    expect(code).not.toContain("cfk_testtoken");
    expect(code).toContain('"http://127.0.0.1:8081/v1/chat/completions"');
    expect(code.indexOf('"http://127.0.0.1:8081/v1/chat/completions"')).toBeLessThan(
      code.indexOf('note="Ready!"'),
    );
    // Avoid Python 3.12-only nested double quotes inside f-strings.
    expect(code).not.toContain('{quant or "."}');
  });
});

describe("chat params for a person's own model", () => {
  it("keeps an empty quant empty instead of inventing a folder", () => {
    expect(chatParams("", 4096)).toEqual({ quant: "", contextSize: 4096 });
    expect(chatParams("  ", 4096)).toEqual({ quant: "", contextSize: 4096 });
  });

  it("trims and keeps an exact GGUF file path", () => {
    expect(chatParams("", 4096, "key", "  quants/model.gguf ")).toEqual({
      quant: "",
      contextSize: 4096,
      apiKey: "key",
      file: "quants/model.gguf",
    });
  });

  it("carries the file through a built manifest and reads back", () => {
    const manifest = buildManifest({
      task: "chat",
      preset: "My-Model-GGUF",
      repository: "owner/My-Model-GGUF",
      prompt: "",
      params: chatParams("", 8192, "cfk_testtoken", "model-00001-of-00002.gguf"),
    })!;
    expect(manifest?.params).toMatchObject({ file: "model-00001-of-00002.gguf" });
    expect(isTaskManifest(manifest)).toBe(true);
  });

  it("refuses a saved manifest whose file is not text", () => {
    const saved = {
      version: 1,
      task: "chat",
      preset: "p",
      repository: "owner/repo",
      prompt: "",
      outputName: "cloudfree-chat.log",
      params: { quant: "", contextSize: 4096, file: 5 },
    };
    expect(isTaskManifest(saved)).toBe(false);
  });

  it("generates a notebook that downloads the exact file and its split siblings", () => {
    const manifest = buildManifest({
      task: "chat",
      preset: "My-Model-GGUF",
      repository: "owner/My-Model-GGUF",
      prompt: "",
      params: chatParams("", 4096, "cfk_testtoken", "UD-Q4/model-00001-of-00002.gguf"),
    })!;
    const code = presetNotebook(manifest);
    expect(code).toContain('params.get("file")');
    expect(code).toContain("-00001-of-");
    expect(code).toContain("GGUF file not found");
    expect(code).not.toContain("cfk_testtoken");
  });

  it("generates a repo-root notebook when no quant folder or file is given", () => {
    const manifest = buildManifest({
      task: "chat",
      preset: "My-Model-GGUF",
      repository: "owner/My-Model-GGUF",
      prompt: "",
      params: chatParams("", 4096, "cfk_testtoken"),
    })!;
    const code = presetNotebook(manifest);
    expect(code).toContain('"*.gguf"');
    expect(code).toContain("snapshot_download");
  });
});
