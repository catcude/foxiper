# Foxiper: instructions for Claude

Foxiper is a desktop assistant: a fox who lives behind open windows, chats on a local Qwen model through Ollama, can brainstorm through the signed-in ChatGPT account using Codex CLI, and can hand big builds to Codex ("Code with Foxiper"). This repo is the app.

## Your job right now: set Foxiper up on this Mac

If the person talking to you just cloned this repo, they want Foxiper installed and running on their Mac. Do it for them, step by step, in the terminal. They are not a programmer.

**How to behave**
- Plain, friendly language. Say what you are about to do and why in one sentence, then do it. No jargon.
- One step at a time. After each step, confirm it worked (run the check shown) before moving on. If a check fails, diagnose it and explain simply; don't skip ahead.
- Only install what is listed below. Ask before installing anything else.
- Never use `sudo` without telling them first. Password prompts, browser sign-ins and macOS permission pop-ups are things only they can do: tell them exactly what they will see and what to click, then wait.
- Don't touch their files outside this repo and `~/Desktop/Foxiper`. Don't commit or push anything, and don't change the git remote.
- You can't see their screen. When a step ends with something visible (the fox appearing), ask them to confirm.

**Target:** MacBook Air with an Apple M3 chip and 16 GB RAM (macOS). If `uname -m` isn't `arm64` or memory is under 16 GB, stop and tell them: the model choices below assume this machine.

### Step 0: Check the Mac
```
sw_vers -productVersion; uname -m; echo $(( $(sysctl -n hw.memsize) / 1073741824 )) GB
```
Expect `arm64` and `16 GB`.

### Step 1: Command line tools (gives `git` and a compiler)
They were probably installed already to clone this repo. Check: `xcode-select -p`. If it errors: run `xcode-select --install`. A window pops up; tell them to click Install and wait (several minutes), then re-check.

### Step 2: Homebrew
Probably installed already (the README's "Before you start" uses it). Check: `brew --version`. If missing, they need to run the official installer themselves because it asks for their Mac password. Tell them to type this at the prompt, with the leading `!` so it runs here:
```
! /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```
When it finishes it prints two "Next steps" lines that add Homebrew to the PATH (`eval "$(/opt/homebrew/bin/brew shellenv)"`). Run those, then re-check `brew --version`.

### Step 3: Node.js
Check: `node -v` (need 20 or newer). If missing or old: `brew install node`.

### Step 4: Ollama (runs the Qwen model)
Check: `ollama --version`. If missing: `brew install ollama && brew services start ollama`.
Verify the server is up: `curl -s http://127.0.0.1:11434/api/tags` should print JSON (an empty model list is fine).

### Step 5: Download the Qwen model
`ollama pull qwen3:8b` (about 5 GB, a few minutes; tell them to keep the Mac awake and online).
Verify: `ollama list` shows `qwen3:8b`. Quick test: `ollama run qwen3:8b "Say hi in five words" --think=false` (if that flag is rejected, drop it).
Optional, ask first: `ollama pull qwen3:14b` (about 9 GB) for the `/think` command. Only if they want it; it needs a setting later (Step 9).

### Step 6: Install Foxiper's dependencies
You should be inside the cloned repo (`pwd` ends in `foxiper`). Run `npm install` (downloads Electron, about 100 MB). Then `npm test`; it must print `ok` five or six times with no errors. If a test fails, stop and tell them; don't edit tests to make them pass.

### Step 7: First launch
```
chmod +x start.command && ./start.command
```
Then check the process is alive: `pgrep -fl Electron`.
Tell them what to expect: a fox appears in the bottom-right corner of the screen, and a small fox icon in the menu bar. macOS may ask:
- "Terminal would like to access files in your Desktop folder": **Allow** (Foxiper keeps her folder at `~/Desktop/Foxiper`).
- "Would like to send you notifications": **Allow** (that's how reminders reach her).
Ask them to confirm they see the fox. If not, check `~/Desktop/Foxiper` exists and run `npm start` in the foreground to read any error.
Verify the folders: `ls ~/Desktop/Foxiper` shows `data  drafts  insights  projects`.

### Step 8: Try her out
Ask them to click the fox, type "hello" and send. A reply should appear in a few seconds (the first one is slower while the model loads). The status line at the top of the chat should say `qwen3:8b · Ollama`. If it says "no model found", Ollama isn't running: `brew services restart ollama`.
Then have them type: `remind me in 2 minutes to stretch`. A reminder bubble and a notification should come up in 2 minutes.

### Step 9: Settings (⚙ in the chat window)
Ask what they'd like her to call them and fill in "Your name". If they pulled `qwen3:14b`, set "Bigger model for /think" to `qwen3:14b`. Press Save.
Then right-click the fox, choose **Start when my computer starts**.

### Step 10: Code with Foxiper (needs Codex)
Code with Foxiper hands big builds to Codex. Check: `codex --version`.
- Missing: `npm install -g @openai/codex`. If that fails with a permissions error (`EACCES`), don't use `sudo`; instead run `npm config set prefix ~/.npm-global`, add `export PATH=$HOME/.npm-global/bin:$PATH` to `~/.zprofile`, open a new terminal tab, and retry.
- Sign in: they must run `! codex login` themselves (it opens a browser; they sign in with their ChatGPT account). Re-check with `codex --version` and a trivial `codex exec --skip-git-repo-check "reply with the word ready"`.
- **Check the flags this app relies on**, because Codex changes: run `codex exec --help` and confirm these exist: `--json`, `--skip-git-repo-check`, `--sandbox`, `-C/--cd`, `-c/--config`, and that `codex exec resume` exists. If something is named differently, tell the user, and fix `buildArgs` in `super.js` (and its test in `test_super.js`) to match, then run `npm test`.
- **Smoke test** (this is how the app calls Codex):
  ```
  cd ~/Desktop/Foxiper/projects && codex exec --json --skip-git-repo-check --sandbox workspace-write -C . -c sandbox_workspace_write.network_access=true "make a folder called hello-test with a SUMMARY.md that says hi" | head -20
  ```
  Expect JSON lines such as `{"type":"thread.started",...}` and an `agent_message`. If the `-c ...network_access=true` part is rejected, tell the user and set `"superNetwork": false` in `~/Desktop/Foxiper/data/config.json` (packages can't be downloaded then; say so).
  Afterwards ask before deleting `~/Desktop/Foxiper/projects/hello-test`.
- Finally have them press **⚡ Code with Foxiper** in the chat and ask for something tiny ("make me a page that says hello"). A progress line should show while it works and a plain-language answer should follow. If it prints a message about Codex not being installed or signed in, go back to the steps above.

### Step 11: Where this code came from
Run `git remote -v` and `git status`. Just tell them (don't change anything): this folder is a copy of a public GitHub project; running `git pull` here fetches updates, and their own copy (a fork) stays theirs. If `npm install` or the app created files that git now shows as changed (not `node_modules/`, which is ignored), mention it and leave them alone.

### Step 12: Wrap up
Summarize in a few friendly lines: what's installed, where her folder is (`~/Desktop/Foxiper`: `projects` for things Codex builds, `brainstorm` for OpenAI sessions, `drafts`, `insights`, `data`), and the things to try (reminders, drag a PDF onto the chat, Code with Foxiper). Tell them to run `./start.command` from this folder if Foxiper isn't running after a restart, or just use the login item from Step 9.

### If something goes wrong
| Symptom | Fix |
|---|---|
| Fox never appears | `npm start` in the foreground and read the error; check `pgrep -fl Electron` |
| "no model found" in the chat | `brew services restart ollama`, then `ollama list` |
| Replies take over a minute | Normal for the first message (model loading); if always, check no other heavy apps are open |
| No reminders/notifications | System Settings → Notifications → Electron (or Foxiper) → Allow |
| `Desktop` folder access denied | System Settings → Privacy & Security → Files and Folders → allow Desktop for Terminal |
| `codex: command not found` inside Foxiper only | Foxiper runs Codex through a login shell; make sure the PATH line is in `~/.zprofile` (not only `~/.zshrc`) |
| Fox is frozen/a still picture | By design: her animation pauses whenever any program window is open |

## Working on the code (for later sessions)

- Electron app, plain CommonJS, no build step. `npm start` runs it, `npm test` runs the checks (`test_*.js`, no framework).
- `main.js` windows and IPC, `assistant.js` the brain (Qwen via Ollama, memory, reminders, tools), `insights.js` project reviews, `super.js` Codex bridge, `files.js` project reading, `macapps.js` drafting into Pages/Numbers, `desktopwatch.js` window tracking, `fairy.html` / `chat.html` the two windows.
- Her folder is `~/Desktop/Foxiper` (override with `FOXIPER_HOME`): Qwen can read `projects/` and create a single folder there on request; Codex (Code with Foxiper) writes project files. Brainstorm sessions live in `brainstorm/` and use Codex CLI authenticated with the user's ChatGPT account, with a read-only sandbox and no API key.
- Keep it simple: smallest change that works, one runnable check for non-trivial logic.
