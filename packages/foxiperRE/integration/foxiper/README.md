# Connecting Foxiper

`foxiper-e24654b.patch` is a draft for Codex to review, apply and correct on her Mac. It applies cleanly to Foxiper `e24654b`. Its tests pass on Linux, and its client was run against the real app there. The Keychain and `open` calls have not run.

## What it changes

- `realty.js`: starts the app if needed, reads the token from Keychain, calls the six tools.
- `assistant.js`: a real estate message gets its own turn, with only these tools. No memory, notes, attached file or earlier chat goes along. The conversation is held in memory for 15 minutes, and only a marker is written to `history.json`.
- `main.js`: real estate messages are never offered to Super Foxiper. `/desk` is refused while Super Foxiper is on.
- `chat.html`, `preload.js`: the Real Estate button. Alt+1 to Alt+6 are unchanged.

A message counts as real estate when it starts with `/desk`, or uses a phrase such as "my client", "open house" or "listing copy" and the app is installed. A message that does neither stays in ordinary chat and is saved there, even if it names a client. A plain "remind me to call Elena at 3" also stays an ordinary Foxiper reminder.

It refuses to run if Foxiper's model address isn't on this Mac.

## The six tools

`POST http://127.0.0.1:<port>/tools/<name>` with `Authorization: Bearer <token>` and a JSON body. The port is in `service.json`. Requests with a browser Origin or another Host are refused.

| Tool | Body | Result |
|---|---|---|
| `open_app` | `screen`, `record` | Opens the window |
| `get_today` | none | Tasks, people to contact, dates she confirmed, drafts waiting, listing ids |
| `add_note` | `text`, `contact_id` | A suggestion she confirms on Today |
| `find_contact` | `name` | Up to five ids, names and roles |
| `draft_follow_up` | `contact_id`, `goal`, `channel` | A draft waiting for approval |
| `draft_listing` | `property_id`, `formats` (`mls`, `caption`, `buyer_email`, `flyer`) | Drafts waiting for approval |

There is no tool to approve, send, publish, delete, or change a permission or setting. Don't add one.
