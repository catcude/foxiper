# Foxiper Real Estate

A desktop app for a licensed Texas agent, opened from Foxiper. Records stay in a database on her Mac, and drafts are written by the Qwen model already running there. Nothing is sent or posted by the app.

| File | For |
|---|---|
| `PLAN.md` | Scope and rules. It wins any disagreement. |
| `FINDINGS.md` | What Foxiper's source shows, and what still has to be checked on her Mac |
| `INSTALL.md` | Install with one script, by hand or with Codex; connect, test, update, remove |
| `GUIDE.md` | Her: one page on using it |
| `integration/foxiper/` | A draft patch for Foxiper |

```
npm ci
npm test            # rules and the Foxiper link
npm run test:e2e    # the real window, with a stand-in model. On Linux without a screen: xvfb-run -a npm run test:e2e
npm run dev
```

`src/core` holds the rules and never imports Electron. `src/main/http.ts` is everything Foxiper can do; `src/main/ipc.ts` is everything the window can do. Approving, deleting, permissions, settings and restore exist only in the second one. Keep it that way.

`src/main/platform/mac.ts` is the only Mac-specific file.

This repo holds code and made-up people only. No client data, database, keys or tokens.
