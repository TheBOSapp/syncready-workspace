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
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- The BOS app itself is the single file `public/bos.html`, shown full-screen in an iframe by `src/routes/index.tsx`; replace that file to ship a new app version. Why: keeps the user's app untouched.
- Accounts and data: Microsoft Entra ID (MSAL.js v5) and Microsoft Graph only, no backend and no database. Do not reintroduce Supabase auth or sync into the app shell. Why: the user requires it.
- Sync lives in `src/lib/microsoftSync.ts` and shares only the keys listed in `src/lib/bosData.ts` (never all of localStorage: it also holds sign-in tokens). Each workspace has its own device copy (`src/lib/localVault.ts`); cloud data is written into localStorage only while the `bos.html` frame is not mounted. Why: prevents overwritten edits and data crossing between companies.
- The MSAL redirect URI is `<app url>redirect.html` (`pages/redirect.html`); setup is described in `docs/microsoft-setup.md`. Microsoft sign-in works in the GitHub Pages build only.
- PWA uses vite-plugin-pwa with `registerType: "prompt"` (not autoUpdate) because the user wants an "install update" button; registration only in `src/lib/pwa.ts`.
- GitHub Pages: a separate static build (`vite.pages.config.ts`, entry `pages/`, output `dist-pages/`) deployed by `.github/workflows/pages.yml`; the shell UI lives in `src/components/BosShell.tsx`, shared with the Lovable route. Why: github.io can't run the TanStack Start server. Use `import.meta.env.BASE_URL` for app paths, never a leading `/`.
- GitHub Pages opens the app only when launched as an installed app; a browser tab shows `src/components/InstallGate.tsx` (wired in `pages/main.tsx`). Why: the user requires install before use. The Lovable route stays ungated.
- With the user's approval, `public/bos.html` may be edited; keep changes additive (the `v40`–`v42` blocks before `</body>`) where possible. Why: easy to review or carry into a new app version.
