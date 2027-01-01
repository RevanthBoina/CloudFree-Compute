# Kaggle Model Testing & UX Playbook

> **Living Rule — Keep This Growing & Accurate:**
> Whenever you test a new model, hit a new failure, or find a faster/simpler pattern in this repo, **rewrite or append the relevant section below** with the verified fact (remove or fix anything that becomes outdated). Keep every bullet crisp, concrete, and verified — never speculate.

## 1. Environment & Tooling Tricks
- **Bun version:** `expo/bun.lock` uses `lockfileVersion: 3`. Use **Bun 1.5.0+** (`~/.bun/bin`).
- **Targeted verification only:** Do **not** run root `bun run lint` (pre-existing Prettier errors across unrelated files) or full-repo test suites for small edits. Run `bun run --cwd expo typecheck`, `bunx --cwd expo oxlint <edited files>`, and targeted `bunx vitest run <related test>`.
- **Expo web env vars:** Source root `.env` and export `EXPO_PUBLIC_SUPABASE_URL="$SUPABASE_URL"` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY"` before `expo start` / `expo export` — otherwise `RootLayout` throws and renders a blank white screen.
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
- **Pre-flight before every Kaggle push:** Always run `python3 -m py_compile` on the generated runner script **plus** a 3-second local mock chunked-SSE test on `ProxyHandler` (streaming chunks + non-streaming + `401`/`200` on `POST /v1/stop`) before spending a ~6-minute Kaggle GPU boot.

## 3. Model Pre-Requirements Checklist (`2× Tesla T4`, 30 GiB VRAM)
Before adding or running a model preset:
- Check exact Hugging Face repo, `gated` status (`false` = no HF token required), license, shard count, and total GB.
- Pick the best quant that fits `2× T4` (`30 GiB` VRAM) with mmap/CPU offload flags where supported (for `unsloth/Qwen4-35B-A3B-GGUF` `UD-IQ3_XXS`: `26.84 GiB` across 2 shards, `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU`).
- Do **not** launch unquantized models that exceed `2× T4` VRAM (e.g., `Qwen/Qwen4-35B-A3B` safetensors at `105.84 GiB`).
- Keep `verifyProvider()` passing `thinking: false` so verification never stalls on internal reasoning tokens.
- Keep cold-start progress notes simple and friendly (`Going to start…` → `Starting…` → `One moment…` → `Almost ready…` → `Ready!`).
- Consider sending one tiny internal `"Hi"` warmup request to `127.0.0.1:8081` before emitting `ready` (cold first prompt was `17.2s`, warm was `0.44s` / `22.3 tok/s`).

## 4. UX & Live Preview Testing Rules
- **No dead-ends for first-time users:** Never show disabled prerequisite buttons or `"go to Profile/Settings"` error strings. Route directly with `expo/lib/navigation.ts` (`openKaggleConnect()`, `openSignIn()`, `goBackOrHome()`), and auto-return when `?then=back` is passed.
- **Browser preview proxy quirk:** If the built-in browser preview proxy returns `403` on dynamic Expo JS chunks (`/provider`, `/settings`), run Python Playwright directly against `http://127.0.0.1:8080`.
- **Web API key reload caveat:** On web, API keys live only in memory while `state.provider` persists in `localStorage`. Never use full-page `page.goto()` between `/provider` and `/` in tests — use real in-app SPA taps.
- **Cleanup:** Always verify Kaggle kernels exit (`complete` or `cancelAcknowledged`) and delete temporary `/tmp/*` keys/endpoints when finished.

## 5. Model Test Log (Append New Results Here)
| Model | Quant | Size | HF Token? | Cold Start | Warm TTFB / tok/s | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `unsloth/Qwen4-35B-A3B-GGUF` | `UD-IQ3_XXS` | `26.84 GiB` (2 shards) | No | `6m 23s` | `0.44s` / `22.3 tok/s` | Full UI suite passed (Markdown, Copy, Thinking, Regenerate, Stop generating, `POST /v1/stop` → `complete`, 0 console errors). |
