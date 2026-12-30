# Contributing

Thanks for looking. This repository is a working app, so the rules are about keeping it verifiable rather than
about process for its own sake.

## Before you open a pull request

Run the verification set from the README and paste the result into the description:

```sh
bun run test
npx tsc --noEmit
cd expo && npx tsc --noEmit && bun run lint
bun run build
bun run gen:api --check
```

## What not to do

- **Do not edit generated files by hand.** `expo/lib/api.gen.ts`, `expo/lib/api-contract.json` and
  `src/routeTree.gen.ts` come from `bun run gen:api` or the framework.
- **Do not change the database.** `supabase/migrations/` and `drizzle/` are managed by Lovable; ask for a schema
  change instead of writing one (see `AGENTS.md`).
- **Do not add secrets.** Keys go in SecureStore on the device or in the host's secret store — never in the repo,
  a fixture, a comment, or a test expectation.
- **Do not rewrite published history** on the connected branch: Lovable syncs it.

## How the code is arranged

- One state store: `expo/lib/app-state.tsx`. New device-local data goes there behind a sanitiser, not into a
  second store.
- One registry for models: `expo/lib/models/registry.ts`. A model name appears nowhere else.
- One status vocabulary: `KaggleJobStatus`, with `TaskStage` derived from it and from the notebook's stage lines.
- Pure logic (grouping, filtering, parsing) lives in `expo/lib/**` and is tested from `src/lib/**/*.test.ts`.

## Commit messages

Say what changed and why, in the imperative, with a body only when the reason is not obvious from the diff.
