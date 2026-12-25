# Findings

Read from Foxiper's source at `e24654b`, in the cloud. Nobody has inspected her Mac yet, so the second table is open.

## Answered by the source

| Question | Answer |
|---|---|
| Framework | Electron 33, plain CommonJS, no build step, started with `npm start` |
| Where a button goes | `chat.html`, the `#cmds` grid, after `#superBtn`. The call goes through `preload.js` and `main.js`. |
| How it calls tools | A `TOOLS` list and `runTool` in `assistant.js`. No MCP or HTTP server. |
| Model | Local Qwen through Ollama at `127.0.0.1:11434`, 8,192-token context, unloaded after 10 minutes. LM Studio also works. |
| Lesson-plan app | None in this version of the source |

## For Codex to check on her Mac

| Check | Answer |
|---|---|
| Chip and memory | |
| Free disk space | |
| macOS version (13 or later needed) | |
| FileVault on or off | |
| Whether iCloud syncs the Desktop | |
| Which Foxiper commit is installed, and any local changes | |
| Model name and address in Foxiper's settings | |
| Node version, Xcode command line tools | |

## Where PLAN.md needed a change

1. **Chat history.** Foxiper writes every chat message as plain JSON to `~/Desktop/Foxiper/data/history.json`, and iCloud may sync the Desktop. The patch gives real estate messages their own turn and saves only a marker. Client details typed into ordinary chat are still saved there.
2. **Super Foxiper runs in the cloud.** It sends text to Codex. Real estate requests are never offered to it, and `/desk` is refused while it is on. If she types client details into Super Foxiper without `/desk`, they still go.
3. **Dictation.** macOS dictation works in every text box, so the app has no microphone code and asks for no permission.
4. **Two agreement dates.** PLAN.md has the app warn about ads after a listing agreement ends or a sale closes. Past the 10-day limit the app now blocks approval.
5. **Restoring a backup** keeps any opt-out or "do not contact" recorded after that backup was made.
6. **Foxiper changes.** PLAN.md gives these to Codex. `integration/foxiper/` holds a draft to review and correct. It has not been run on a Mac.

## Answers from the owner, 25 December 2026

| Question | Answer |
|---|---|
| Broker name | Given as "Four 22 realty group, llc". Public listings spell it differently (`PLAN.md`, section 1), so she copies it from her TREC license record into Settings and confirms it there. |
| Broker's rules | Follow state law and TREC advertising rules. The broker has no rules for AI use. |
| MLS | Unlock MLS, formerly Austin Board of Realtors |
| Public remarks | A pasted list, author not given: no commission offers or concessions tied to paying a buyer's agent; no names, contact details, links or calls to action; no codes, access, occupancy or open house details; no discriminatory or steering language. |

The app stops an MLS description that breaks one of these, and points out a plain seller credit. A pattern list will miss some wordings. It does not detect defamatory wording.

Unlock MLS's [glossary](https://assets.unlockmls.com/pu0snv8rn9fa/5iA3bLTWKv0dL7qVUQCrJR/ec53ecf7e15ba7d12baff138c15e77ab/2020_MLS_Glossary_of_Terms.pdf) (2020, read through a search summary) also keeps entry details, seller or tenant information and member contact details out of public remarks. The current rulebook has not been read. [Unlock MLS compliance](https://www.unlockmls.com/compliance) has the current material.

Later the same day: the broker supplies no CRM. She has paid for Buffini's CRM in the past. Public remarks stop at 1,024 characters, with the strongest highlights in the first 550.

Asked what she liked in Buffini's CRM, she named relationships, letters, drop-bys, groups she makes herself and useful seasonal emails. She didn't like automatic emails, she wasn't good at tracking contacts, and she now teaches full time. So the app has groups, a short weekly list, one-press logging, letters and group emails she sends herself. It doesn't read her messages or call history: macOS would need Full Disk Access, which opens everyone's private messages to the app.

Still open: what Unlock MLS says about AI. Until that is answered in writing, no MLS records go into the app.

One of Foxiper's own tests, `test_commands.js`, fails on Fridays with or without the patch. It expects "tomorrow" to come before "Friday".
