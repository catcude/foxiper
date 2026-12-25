# Foxiper: a desktop fox for your local Qwen

A small fox stands in a corner of your screen, with no box around her. Hover and she powers up and says hi, click and a chat opens, and while she works on an answer she goes into thinking mode. **Her animation plays only while the desktop is showing**: open windows cover her, and she holds still while they are open. Behind her is a personal assistant running on your own Qwen model; ordinary Foxiper chats stay on your computer.

Built from Wren (a similar Windows assistant), for a Mac (Apple Silicon) and Codex instead of Telegram and Claude.

## Her folder
On first start she creates `~/Desktop/Foxiper/`:

| Folder | What it is |
|---|---|
| `projects/` | Repos and apps Codex adds. Qwen can read these and create one folder when asked (inside the selected project, or at the root); Codex builds and edits project files. |
| `insights/` | Her reviews of your projects, one file per project (`archive/` keeps older ones). |
| `drafts/` | Documents and spreadsheets she writes for you. They open in Pages and Numbers. |
| `data/` | Her memory, reminders, notes, chat history and settings. |

## What she does
- **Memory, reminders, notebook**: "remind me every Friday at 2 to submit payroll", "add a note: ...", "remember that I'm allergic to cats".
- **Morning check-in** at 8:00 (change it in Settings).
- **Reading files**: drag a PDF, Word or text file onto the chat, click 📎, or type a path like `~/Downloads/report.pdf`.
- **Drafting**: "draft a letter to my landlord" saves a .docx and opens it in Pages; spreadsheets become .csv in Numbers.
- **Projects**: "what's going on in the film project?" She reads the `projects/` folder (read-only).
- **💡 Brainstorm with Foxiper**: a separate ChatGPT conversation for exploring ideas. It uses the signed-in ChatGPT account through Codex CLI, so it does not need an API key; ChatGPT plan limits apply. Each session is saved under `brainstorm/`; press **End brainstorm & save summary** to create that session's `SUMMARY.md`.
- **Newsfeed** (Alt+5): every `SUMMARY.md` under `projects/`, sorted into what needs you / what's next / what's done.
- **Insights** (Alt+6): she reads each `SUMMARY.md` and writes `insights/<project>.md`: a verdict, what's working, gaps, directions. Every gap quotes the summary and cites its path, and a gap whose quote isn't really in the summary is thrown out. Each file ends with a **For Codex** section. The ⧉ button on an insight copies a ready-made request, such as "read this insights file and make the fixes", to paste into Codex. She writes insights automatically (one a minute) when a summary changes; turn that off in `data/config.json` (`autoInsights`).
- **⚡ Code with Foxiper**: a button that hands a big job (an app, a website, a script, installing something) to **Codex** on her Mac, shown as if she's chatting with Foxiper. You see what Codex is doing as it works, and the answer in plain language. Codex works only inside `~/Desktop/Foxiper/projects/` (it can't change anything else on the Mac), keeps a `SUMMARY.md` in each project so the newsfeed and insights pick it up, and remembers the conversation until you type `/new`. **Stop building** cancels a run. If you ask the everyday model for something that big, she offers to switch. Needs Codex CLI installed and signed in with your ChatGPT account: if `codex --version` fails, run `npm install -g @openai/codex`; then run `codex login` and choose ChatGPT sign-in. Optional settings in `data/config.json`: `superNetwork` (default true, lets it download packages), `superSandbox` (default `workspace-write`), `superModel`.
- **📚 Lesson Plan with Foxiper**: button placeholder; its purpose will be added later.
- **Buttons** in the chat (recall, remember, think, schedule, newsfeed, insights, draft) just put the matching command in front of what you type.
- **/think**: start a message with `/think` for the bigger model (set `thinkModel` in Settings).
- **Shortcuts that work even if the model can't use tools**: `/remember`, `/forget`, `/memory`, `/remind 10m ...`, `/schedule ...`, `/cancel <id>`, `/reminders`, `/note`, `/notes`, `/recall`, `/help`.

Not built yet: voice ("Hi Foxiper"), and talking to her from a phone.

## Before you start (get the code)
In Terminal:
1. `xcode-select --install`, then wait for it to finish (gives you `git`).
2. Install Homebrew: https://brew.sh (paste the one line shown there; it asks for your Mac password). Run the two "Next steps" lines it prints.
3. `brew install node`
4. `git clone https://github.com/JFeelgoodOfficial/foxiper.git ~/foxiper-app` then `cd ~/foxiper-app`. To keep your own copy, fork the project on GitHub first and clone your fork's address instead.
5. Install Claude Code (https://docs.claude.com/en/docs/claude-code/setup has the current one-line installer), then run `claude` inside `~/foxiper-app`. It reads `CLAUDE.md` automatically and installs the rest for you, step by step. Or follow "Setup (Mac)" below by hand.

## Setup (Mac)
1. Install **Node.js** (LTS) from https://nodejs.org and **Ollama** from https://ollama.com.
2. Download Qwen models in Terminal. For a MacBook Air M3 with 16 GB: `ollama pull qwen3:8b` (everyday chat, reminders, insights; about 5 GB). Optional, for `/think`: `ollama pull qwen3:14b` (about 9 GB), then put `qwen3:14b` in ⚙ Settings under "Bigger model for /think". On 16 GB the two can't both stay loaded, so the first `/think` after normal chat takes a few extra seconds while they swap. She picks the first model with "qwen" in its name, or you can choose one in ⚙ Settings.
3. Double-click `start.command`. If macOS says it can't open it: right-click → Open, or run `chmod +x start.command` once.
4. Right-click the card for "Start when my computer starts".

## Her look
`assets/animations/*.webp`: `stand` (idle), `walk` (every so often), `thinking` (while answering), `power-up` (hello), `roar` (reminders), plus `still.png` (shown while a window is open). They are cut-outs with soft transparent edges. The originals (dark backgrounds) are in `assets/animations/original/*.gif`. Drag the little grip at the top of her to move her; the size slider is in ⚙ Settings. To change the name, use Settings.

## Tests
`npm test`
# Install Foxiper Real Estate

Double-click `install-real-estate.command` in this folder. It installs dependencies, runs both apps' checks, builds and updates Foxiper, installs Foxiper Real Estate, then opens both apps. Quit Foxiper first if it is running. No `sudo` is needed. Foxiper Real Estate's source is bundled under `packages/foxiperRE/` and is also maintained at [catcude/foxiperRE](https://github.com/catcude/foxiperRE).
