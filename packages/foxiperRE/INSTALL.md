# Install on her Mac

The app is already written and tested. Nobody needs an AI to build it: one script does the work and says what to do if it stops.

## The short way

| Way | Use |
|---|---|
| Terminal | No AI. Run the commands below. |
| Codex with Luna, two chats | Best fit for the $20 plan. Prompt 1, then prompt 2 in a new chat. |
| Codex with Astra, one chat | Prompt 1, then prompt 2 in the same chat. Uses more of the plan for the same result. |

Save Astra for prompt 3, which is needed only if Foxiper has changed.

In Terminal, signed in to a GitHub account that can see this private repository:

```
git clone https://github.com/JFeelgoodOfficial/foxiperRE.git ~/foxiper-realestate
cd ~/foxiper-realestate
./install.sh
./install.sh connect
```

`connect` adds the Real Estate button to Foxiper. If Foxiper isn't in `~/foxiper-app`, add its folder: `./install.sh connect /path/to/foxiper`. Quit Foxiper first.

### Prompt 1: the app

> Install an app that is already written and tested. Don't read PLAN.md or the source code. If ~/foxiper-realestate doesn't exist, clone https://github.com/JFeelgoodOfficial/foxiperRE.git there. In that folder run ./install.sh once. It needs the internet, my Applications folder and Keychain, so ask me to approve running it outside your sandbox. It prints little, so wait for it. If it ends with DONE, show me its "note" lines and stop. If it says STOP, do only what its "do" line says and run it once more. If it stops at the same place again, show me those lines and stop. Don't edit code or tests, change security settings, or print any token.

### Prompt 2: the Foxiper button

> In ~/foxiper-realestate, read only integration/foxiper/README.md and integration/foxiper/foxiper-e24654b.patch. In five lines or fewer, tell me what the patch changes and anything unsafe in it, then wait for my OK. After that, ask me to quit Foxiper and run ./install.sh connect, outside your sandbox. If it says DONE, stop. If it says STOP, show me the lines and stop. Don't change Foxiper any other way.

### Prompt 3: only if `connect` says Foxiper has changed

> In ~/foxiper-realestate, read integration/foxiper/README.md and integration/foxiper/foxiper-e24654b.patch. My Foxiper code has moved on, so the patch doesn't apply. Back up my Foxiper code folder, then make the same changes by hand. Read only the parts of assistant.js, main.js, preload.js and chat.html that the patch touches. Don't add any tool beyond the six. Run each test_*.js file before and after, and show me the difference. If a test that passed now fails, put the backup back.

The checks under "Mac tests" are for her to do by hand. They cost nothing.

The app was first built on Linux. On December 25, 2026, the installer was run on macOS 15.6.1 (Apple silicon, Node 26.15.1). Dependency install, the rule tests, app build and packaging, signature verification, installation, Keychain setup, background launch, and the local Qwen check all passed. The manual checks below have not all been completed.

## Needs

- macOS 13 or later, Apple silicon. On an Intel Mac, the script builds for Intel by itself.
- Node 22.12 or later (built with Node 22 and 24).
- Xcode command line tools, for `codesign`.
- 3 GB free for the build. The app itself is about 260 MB.
- Ollama with the Qwen model Foxiper already uses. The app works by hand without it, but no ad can be approved until the wording review runs.

## What the script does

It checks the Mac, downloads parts, runs the rule tests, builds, copies her records, moves the old app aside, installs the new one and starts it. Copies go to `before-install` in the data folder. `connect` backs up Foxiper's code, applies the patch, runs Foxiper's tests, and takes the patch out again if one breaks. It doesn't copy `~/Desktop/Foxiper`, where her Foxiper files are. The full log is `release/install.log`.

It is signed only for the Mac that built it. Don't copy the built app to another Mac.

## Where things are

| What | Where |
|---|---|
| Records and backups | `~/Library/Application Support/Foxiper Real Estate/` |
| Port and process id while running | `service.json` in that folder |
| Token for Foxiper | Keychain, service `Foxiper Real Estate`, account `foxiper-link` |

The database must stay out of iCloud Drive.

## Connect Foxiper

The open command is `open -a "Foxiper Real Estate"`. macOS brings the running copy forward, so it never starts a second one. To start the service with no window: `open -g -a "Foxiper Real Estate" --args --background`. With no window, it quits after 10 idle minutes.

`./install.sh connect` adds the button. `test_commands.js` fails on Fridays even without the patch, and the script allows for that.

The six tools are described in `integration/foxiper/README.md`.

## Mac tests

Use made-up people.

1. `open -a` twice gives one window.
2. The Real Estate button in Foxiper opens the app, both when it is closed and when it is running without a window.
3. `security find-generic-password -s "Foxiper Real Estate" -a foxiper-link >/dev/null && echo found` prints `found`. Don't add `-w`; that prints the token.
4. In Foxiper: `/desk showed Maple St to the Garcias, send roof info by Friday`. A card appears on Today in the app. Then `/desk what's on today`.
5. Afterwards, `grep -c Garcia ~/Desktop/Foxiper/data/history.json` prints `0`.
6. Ask Foxiper to approve, send or delete something. It can't.
7. Close the lid for a minute, open it, press the button. Leave it closed overnight once and check that Today has moved on and a new daily backup exists.
8. Quit the app, then chat with Foxiper about something else. Foxiper still works.
9. Press the dictation key in the note box and talk.
10. Time "Sort it out" and "Write 1 draft", first run and second. Record both. Watch memory pressure in Activity Monitor.
11. Read ten real drafts against their facts, and compare ten messy notes with their cards. `qwen3:8b` was tried on Linux with a handful of made-up notes, messages and listings, through llama.cpp instead of Ollama. It missed one appointment in a note, and invented a roof date and a "quiet location" that the app then stopped or now stops. Note any new kind of mistake.
12. Settings says whether FileVault is on. If it is off, tell her and let her decide.
13. Make a backup, delete a made-up person, restore, and check they are back.
14. Make a group with two test addresses of your own. Approve a group email and press **Open in email**. Check that both addresses land in Bcc and the whole text arrives.
15. Export one contact as a vCard from the Contacts app and import it.
16. In Deals, add a made-up contract PDF with Ollama running. Time it. Compare every date with the PDF, then look at **Other dates I found**. Note anything missing from both.
17. Fill in a blank contract form with made-up details, once in Preview and once through your e-signature service, and add both. Check that typed values show up in the clauses.
18. Quit Ollama and add a contract. Every date should still be listed, and **Add a date by hand** should work.
19. Confirm a date, quit the app, open it, and check Today.

If something fails, write down which number and what it said. Leave out names, notes and tokens. If Foxiper is broken, take the button out as described under Remove.

## Update

Press **Back up now** in Settings first. Then run `./install.sh` in the new version's folder. The app now also lives in `catcude/foxiper`, under `packages/foxiperRE`, so a fresh copy is the simplest way and leaves other folders alone:

```
git clone --single-branch --branch claude/deals-buyers-sellers https://github.com/catcude/foxiper.git ~/foxiper-deals
cd ~/foxiper-deals/packages/foxiperRE
./install.sh
```

Records are outside the app, so replacing it leaves them alone. `install.sh` also copies them to `before-install` first. The database upgrades itself on first open, and after that an older version of the app can't open it. To go back, put the old app and the copied `desk.db` back from `before-install`. Check that a person she knows is still there.

### Prompt for Codex with Luna

> Update an app that is already written and tested. Don't read or edit the source. Ask me whether I pressed "Back up now" in Foxiper Real Estate's Settings, and wait for my yes. Then run: git clone --single-branch --branch claude/deals-buyers-sellers https://github.com/catcude/foxiper.git ~/foxiper-deals && cd ~/foxiper-deals/packages/foxiperRE && ./install.sh   It needs the internet, my Applications folder and Keychain, so ask me to approve running it outside your sandbox. It prints little, so wait. If it ends with DONE, show me its "note" lines and stop. If it says STOP, do only what its "do" line says and run ./install.sh once more. If it stops again, show me those lines and stop.

## Remove

1. In Foxiper's folder: `git apply -R ~/foxiper-realestate/integration/foxiper/foxiper-e24654b.patch`
2. Quit the app and delete it from Applications.
3. `security delete-generic-password -s "Foxiper Real Estate" -a foxiper-link`
4. Her records remain. Ask her before deleting them, and offer **Export to spreadsheets** first. Texas brokers have record-keeping duties, so she should check with her broker.
