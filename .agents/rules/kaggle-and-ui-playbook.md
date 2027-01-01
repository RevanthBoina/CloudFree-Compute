# Kaggle Model Testing & UX Playbook

> **Living Rule — Keep This Growing & Accurate:**
> Whenever you test a new model, hit a new failure, or find a faster/simpler pattern in this repo, **rewrite or append the relevant section below** with the verified fact (remove or fix anything that becomes outdated). Keep every bullet crisp, concrete, and verified — never speculate.

## 1. Environment & Tooling Tricks
- **Bun version:** `expo/bun.lock` uses `lockfileVersion: 3`. Use **Bun 1.5.0+** (`~/.bun/bin`).
- **Targeted verification only:** Do **not** run root `bun run lint` (pre-existing Prettier errors across unrelated files) or full-repo test suites for small edits. Run `bun run --cwd expo typecheck`, `bunx --cwd expo oxlint <edited files>`, and targeted `bunx vitest run <related test>`.
- **Expo web env vars:** Source root `.env` and export `EXPO_PUBLIC_SUPABASE_URL="$SUPABASE_URL"` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY"` before `expo start` / `expo export` — otherwise `RootLayout` throws and renders a blank white screen.
- **Expo web export (`react-native-worklets`):** Do not spread inside `usePanGesture({...})` (raises `WorkletsBabelPluginError: 'SpreadElement' as to-be workletized argument is not supported for object hooks`); pass explicit `activeOffsetX` / `activeOffsetY` properties (`expo/lib/motion.ts`).
- **Background tasks:** Keep at most **one** local preview server running; kill stale servers/pollers immediately.
- **Android APK builds on remote VMs:** If `repo.maven.apache.org` returns HTTP `429`, add a local `~/.gradle/init.d/maven-mirror.gradle` (outside the repo) redirecting Maven Central to `https://maven-central.storage-download.googleapis.com/maven2/` inside `gradle.beforeSettings` — and keep `gradlePluginPortal()` **after** it so plugins like `spotless` still resolve. Use `-PreactNativeArchitectures=arm64-v8a` for fast test APKs (4-ABI universal builds take ~30+ min).
- **GitHub Release asset upload note:** If `gh release create` succeeds on `api.github.com` but fails with `401` on `uploads.github.com`, reconnect the GitHub plugin or upload the built APK via the connected Google Drive plugin (`application/vnd.android.package-archive`).

## 2. Kaggle API & Runner Rules
- **Username-free auth (`KGAT_`):** `GET /api/v1/hello` returns `{"userName":"..."}` even for 0-notebook accounts. Do **not** require a manual Kaggle username for `KGAT_` bearer tokens.
- **Shell calls:** Always call Kaggle with `curl -H "Authorization: Bearer ${KAGGLE_API_TOKEN}"`. Python `urllib`'s default User-Agent returns `403`, and proxy-swapped tokens may not literally start with `KGAT_` inside JS/Bun `process.env`.
- **Live log streaming (NOT `/output`):** `/api/v1/kernels/output` stays empty while a kernel is running. Always stream live progress from:
  `GET https://www.kaggle.com/api/v1/kernels/logs/stream/<owner>/<slug>`
- **Clean shutdown (NOT Kaggle cancel API):** `KGAT_` tokens receive `403 kernelSessions.cancel` / `404` on Kaggle's cancel endpoints. Every chat server runner (`expo/lib/tasks/runner.ts`) embeds an authenticated `POST /v1/stop` route on its proxy so one-tap **Stop Server** shuts down Kaggle cleanly (`complete`).
- **Unique notebook titles:** Kaggle rejects duplicate notebook titles even when the slug is new. Always generate matched unique titles/slugs via `uniquePresetRunTarget()` (`expo/lib/kaggle.ts`). Backend `submitRun()` (`src/lib/kaggle/kaggle-jobs.server.ts`) also retries once with a short suffix so older APKs and agent runs self-heal.
- **Python SSE proxy:** Never use `resp.read(1024)` (blocks until 1024 bytes fill and hangs SSE streaming). Use `resp.read1(1024)`, strip `accept-encoding` and `content-length`, and send `Cache-Control: no-cache` + `Connection: close`.
- **Python 3.10/3.11 f-strings:** Do not nest double quotes inside double-quoted f-strings (e.g., use `quant_label = quant or "."` before `f"...{quant_label}..."`).
- **Pre-flight before every Kaggle push:** Always run `python3 -m py_compile` on the generated runner script **plus** a 3-second local mock chunked-SSE test on `ProxyHandler` (streaming chunks + non-streaming + `401`/`200` on `POST /v1/stop`) before spending a ~6-minute Kaggle GPU boot. Use free ephemeral ports (`18080`/`18081`) when `expo-web` occupies `8081`.
- **Root-file GGUFs vs quant folders:** `unsloth/Muse-Glimmer-1.5-30B-GGUF`, `unsloth/gemma-4-31B-it-GGUF`, `unsloth/gemma-4-26B-A4B-it-GGUF`, `unsloth/Inkling-2-Mini-GGUF`, and `ornith-ai/Ornith-1.5-35B-A3B-GGUF` store single `.gguf` files at the **repo root**, not inside `<quant>/` folders. Always set `file` on `ModelPreset` (`expo/lib/models/registry.ts`) and forward it through `chatParams()` in both `expo/app/(shell)/index.tsx` and `expo/app/kaggle-preset.tsx`.

## 3. Model Pre-Requirements Checklist (`2× Tesla T4`, 30 GiB VRAM)
Before adding or running a model preset:
- Check exact Hugging Face repo, `gated` status (`false` = no HF token required), license, shard count, and total GB.
- Pick the best quant that fits `2× T4` (`30 GiB` VRAM) with mmap/CPU offload flags where supported (for `unsloth/Qwen4-35B-A3B-GGUF` `UD-IQ3_XXS`: `26.84 GiB` across 2 shards, `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU`; for `Numaro/Agnes-3.1-Flash-NumaroQ-GGUF` `IQ3_S`: `28.28 GiB` across 2 shards — `17.54 GiB` GPU + `10.74 GiB` CPU PLE).
- Do **not** launch unquantized models that exceed `2× T4` VRAM (e.g., `Qwen/Qwen4-35B-A3B` safetensors at `105.84 GiB`).
- Note `black-forest-labs/FLUX.1-schnell` is `gated: auto` (requires HF token + license acceptance); all 7 chat GGUF repos and `Wan-AI/Wan2.1-T2V-1.3B` are `gated: false`.
- Keep `verifyProvider()` passing `thinking: false` so verification never stalls on internal reasoning tokens.
- Keep cold-start progress notes simple and friendly (`Going to start…` → `Starting…` → `One moment…` → `Almost ready…` → `Ready!`).
- Runner (`expo/lib/tasks/runner.ts`) sends one tiny internal `"Hi"` warmup request (`max_tokens: 1`, `enable_thinking: false`) to `127.0.0.1:8081` before emitting `ready` (Qwen4 cold first prompt was `17.2s`, warm was `0.44s` / `22.3 tok/s`).
- Latest verified `llama.cpp` nightly CUDA 12.8 tag: `b13865` (fallback `b13368`; both return HTTP `200` for `llama-*-bin-ubuntu-cuda-12.8-x64.tar.gz` and `cudart-llama-*-bin-ubuntu-cuda-12.8-x64.tar.gz`).

## 4. UX & Live Preview Testing Rules
- **No dead-ends for first-time users:** Never show disabled prerequisite buttons or `"go to Profile/Settings"` error strings. Route directly with `expo/lib/navigation.ts` (`openKaggleConnect()`, `openSignIn()`, `goBackOrHome()`), and auto-return when `?then=back` is passed.
- **No Google OAuth / Lovable sign-in required for Kaggle:** All 6 Kaggle backend routes (`src/routes/api/public/kaggle*.ts`) declare `public: true` and all 5 Expo Kaggle screens (`index.tsx`, `kaggle.tsx`, `kaggle-preset.tsx`, `kaggle-run.tsx`, `kaggle-job.tsx`) work directly with just a `KGAT_` token. Account sign-in stays strictly optional for chat sync.
- **2-slot batch GPU limit includes `queued` runs:** Kaggle rejects a 3rd push with `Maximum batch GPU session count of 2 reached.` Deleting a notebook does not reliably free a queued batch slot — cancel stuck runs from **Kaggle Active Events** (`https://www.kaggle.com/work`). Home shows a one-tap **`Open Kaggle to stop old runs`** button when this error occurs.
- **Browser preview proxy quirk:** If the built-in browser preview proxy returns `403` on dynamic Expo JS chunks (`/provider`, `/settings`), run Python Playwright directly against `http://127.0.0.1:8080`.
- **Playwright SPA path:** First load shows an onboarding **`Continue`** button; open **`Open menu`** → **`Plugins`** → **`AI provider`** → fill `API base URL`, `Model ID`, `API key` → tap **`Verify & connect`**.
- **Kaggle push `ref` format:** `POST /api/v1/kernels/push` may return `ref: "/code/<owner>/<slug>"` (leading `/code/`). Extract the slug with `ref.rstrip("/").split("/")[-1]`.
- **Web API key reload caveat:** On web, API keys live only in memory while `state.provider` persists in `localStorage`. Never use full-page `page.goto()` between `/provider` and `/` in tests — use real in-app SPA taps. `expo/app/(shell)/index.tsx` now checks `readProviderKey()` and renders an amber tappable `Key needed · Reconnect` pill (routing to `/provider`) instead of a stale green `Live server` dot.
- **Stuck Kaggle queue recovery (`queued` >= 90s):** Kaggle can hold both GPU and CPU runs in `queued` with no `sessionId` (making `Stop Server` fail with `409`/`403`). Both `expo/app/(shell)/index.tsx` and `expo/app/kaggle-job.tsx` now use `queueWaitState()` and `canDismissLocally()` (`expo/lib/kaggle.ts`) to show live elapsed wait time, likely causes at 3m+, one-tap **`Open on Kaggle`**, and **`Dismiss & retry`** / local dismiss on `Stop Server` failure so users are never trapped.
- **Cleanup:** Always verify Kaggle kernels exit (`complete` or `cancelAcknowledged`) and delete temporary `/tmp/*` keys/endpoints when finished.

## 5. Model Test Log (Append New Results Here)
| Model | Quant / File | Size | Arch | HF Token? | Cold Start | Warm TTFB / tok/s | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `unsloth/Qwen4-35B-A3B-GGUF` | `UD-IQ3_XXS/` (2 shards) | `26.84 GiB` (`16.11`+`10.73`) | `qwen4exp` | No | `6m 23s` | `0.44s` / `22.3 tok/s` | Full UI suite passed (`POST /v1/stop` → `complete`, 0 console errors). |
| `unsloth/Muse-Glimmer-1.5-30B-GGUF` | `Muse-Glimmer-1.5-30B-UD-Q5_K_M.gguf` (root, 1 shard) | `17.88 GiB` | `muse-glimmer` | No | *pending token* | *pending* | Fixed missing folder & wrong `Q5_K_M` name (`UD-Q5_K_M`); Apache-2.0. Pre-flight passed. |
| `unsloth/gemma-4-31B-it-GGUF` | `gemma-4-31B-it-Q6_K.gguf` (root, 1 shard) | `23.47 GiB` | `gemma4` | No | *pending token* | *pending* | Fixed missing folder via `file`; Apache-2.0. Pre-flight passed. |
| `unsloth/gemma-4-26B-A4B-it-GGUF` | `gemma-4-26B-A4B-it-Q8_0.gguf` (root, 1 shard) | `25.02 GiB` | `gemma4` | No | *pending token* | *pending* | Fixed missing folder via `file`; Apache-2.0. Tight VRAM (~4.2 GiB headroom); `UD-Q6_K_XL` (`21.70 GiB`) fallback if needed. |
| `unsloth/Inkling-2-Mini-GGUF` | `Inkling-2-Mini-UD-Q8_K_XL.gguf` (root, 1 shard) | `21.30 GiB` | `inkling2_loop` | No | *pending token* | *pending* | Fixed missing folder via `file`; Apache-2.0. Pre-flight passed. |
| `ornith-ai/Ornith-1.5-35B-A3B-GGUF` | `Ornith-1.5-35B-Q5_K_M.gguf` (root, 1 shard) | `23.61 GiB` | `qwen35moe` | No | *pending token* | *pending* | Fixed missing folder via `file`; MIT. Filename omits `-A3B-`. Pre-flight passed. |
| `Numaro/Agnes-3.1-Flash-NumaroQ-GGUF` | `IQ3_S/` (2 shards) | `28.28 GiB` (`17.54`+`10.74`) | `qwen4exp` | No | *pending token* | *pending* | Folder verified; Apache-2.0. Shard 2 is CPU PLE (`-ot per_layer_token_embd=CPU`). Pre-flight passed. |
