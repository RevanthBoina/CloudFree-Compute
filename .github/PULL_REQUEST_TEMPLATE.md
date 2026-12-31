## What changed and why

<!-- One or two sentences. Say what changed and why, in the imperative where it fits. -->

## Verification

Run the set from CONTRIBUTING.md and paste the result:

- [ ] `bun run test`
- [ ] `npx tsc --noEmit`
- [ ] `cd expo && npx tsc --noEmit && bun run lint`
- [ ] `bun run build`
- [ ] `bun run gen:api --check`

## Rules check

- [ ] No generated file edited by hand (`expo/lib/api.gen.ts`, `expo/lib/api-contract.json`, `src/routeTree.gen.ts`)
- [ ] No database schema changed (`supabase/migrations/`, `drizzle/`)
- [ ] No secrets added anywhere (code, fixtures, tests, comments)
