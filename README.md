# CloudFree-Compute

[![CI](https://github.com/RevanthBoina/CloudFree-Compute/actions/workflows/ci.yml/badge.svg)](https://github.com/RevanthBoina/CloudFree-Compute/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A private, local-first AI studio for your phone. Chat with your own model provider, and run image and video
presets on **your own Kaggle compute** — no shared GPU pool, no key of ours in the middle.

The app opens straight into the conversation. Everything else lives in one sidebar: search, projects, compute,
plugins, library, models and settings. There is no bottom tab bar.

> **Status:** the shell, the destination screens, the composer and the preset task pipeline are built. Both model
> presets are marked **experimental** until a run of them has been checked end to end; see
> [`docs/mobile-shell-plan.md`](docs/mobile-shell-plan.md) for exactly what shipped and what did not.

## What it does

- **Conversation first.** Home is the chat. A compact composer (one line, one row of chips) carries the mode
  (Chat / Image / Video), the model or preset, and send.
- **Your compute.** Connect your own Kaggle account with an API token. The key is kept in encrypted device storage
  and sent per request; it is never stored on the server and never appears in a prompt or a card.
- **Real tasks, real stages.** Image and video runs are generated notebooks with a manifest, printing
  `EMPTYFACE_STAGE` lines the app turns into a stage timeline — no invented progress.
- **Library.** Files you save from a run land on the device, with filters, thumbnails and an honest missing-file
  state.
- **Projects, Search, Models, Plugins, Settings.** Each is a real screen reachable from the sidebar; a
  destination appears only when its screen exists.

## How it is built

| Part          | Where                         | Notes                                                                                     |
| ------------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| Phone app     | `expo/`                       | Expo Router + React Native, NativeWind, typed routes                                      |
| Backend       | `src/`                        | TanStack Start with Lovable Cloud; zod-declared operations under `src/routes/api/public/` |
| API contract  | `expo/lib/api.gen.ts`         | **Generated** — `bun run gen:api`, never edited by hand                                   |
| Device state  | `expo/lib/app-state.tsx`      | Chats, projects, drafts, runs and saved files; merged with the account by `sync-merge.ts` |
| Task pipeline | `expo/lib/tasks/`             | Manifest, notebook generator, stage reader                                                |
| Presets       | `expo/lib/models/registry.ts` | FLUX.1-schnell (image) and Wan 2.1 T2V 1.3B (video), both Apache-2.0, both experimental   |

## Getting started

You need [Bun](https://bun.sh) and Node.js 20+.

```sh
bun install                     # root: backend, scripts, tests
cd expo && bun install          # app
```

Run the backend and the app:

```sh
bun run dev                     # backend on http://localhost:3000
cd expo && bun run dev          # app in the browser (Expo web)
```

For a device build, `cd expo && npx expo start` and open it in Expo Go or a development build. The app needs
`EXPO_PUBLIC_LOVABLE_API_URL` pointing at the backend to sign in and sync; without it the app still runs and says
so on screen.

## Verification

The same set is expected before any pull request:

```sh
bun run test                    # vitest: 215 tests
npx tsc --noEmit                # backend and scripts
cd expo && npx tsc --noEmit && bun run lint
bun run build                   # backend build
bun run gen:api --check         # generated client is up to date
```

`cd expo && npx expo export --platform web` proves every route bundles.

## Privacy and security

- No secret is committed. `.env` holds a Supabase **publishable** key, which is safe in a client.
- The web privacy policy, including account-deletion steps, is at [`/privacy`](src/routes/privacy.tsx).
- The Kaggle key lives in SecureStore on the device, is sent only for the request it is needed for, and is never
  written to the database.
- Conversations are device-first; signing in is optional and only mirrors them to your account.
- Coding rules that keep this true are in [`AGENTS.md`](AGENTS.md); how to report a problem is in
  [`SECURITY.md`](SECURITY.md).

## Contributing

Small project, two rules: run the verification set above, and never commit a secret or a hand-edited generated
file. Details in [`CONTRIBUTING.md`](CONTRIBUTING.md); what remains before store submission is tracked in [`roadmap.md`](roadmap.md).

## Licence

MIT — see [`LICENSE`](LICENSE). The model presets load public weights under their own terms (both listed presets
are Apache-2.0), and anything you run on Kaggle is subject to Kaggle's terms and your account's quota.
