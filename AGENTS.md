<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->
- The phone app's backend is the TanStack Start web app at the project root with Lovable Cloud; phone data goes only through zod-declared operations under `src/routes/api/public/` and the generated `expo/lib/api.gen.ts`, so installed builds keep a stable contract.
- Conversations stay local-first in `expo/lib/app-state.tsx` and are merged with the account by `expo/lib/sync-merge.ts` (newest copy wins); sign-in is optional so the app works without an account.
- **Living Playbook (read & keep updated):** Before testing Kaggle models, modifying `expo/lib/tasks/runner.ts`, or building APKs, read `.agents/rules/kaggle-and-ui-playbook.md` for verified shortcuts, quant/VRAM limits, SSE proxy rules, and first-time user UX rules. Whenever you verify a new model, hit a new failure, or find a better trick, **rewrite/update `.agents/rules/kaggle-and-ui-playbook.md`** with your experience so the rules keep improving.
- **First-time user routing:** Never leave dead-end error strings or disabled prerequisite buttons — route users directly with `expo/lib/navigation.ts` (`openKaggleConnect()`, `openSignIn()`, `goBackOrHome()`), and use `uniquePresetRunTarget()` (`expo/lib/kaggle.ts`) so Kaggle notebook titles never collide.

