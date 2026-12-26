# Updating Foxiper Real Estate on this Mac

The app is already written and tested. To update it, do only these steps. Don't read other files, PLAN.md, CLAUDE.md or the source, and don't explore the repo.

1. Ask: "Did you press Back up now in Foxiper Real Estate's Settings?" Wait for a yes. If the app won't open, say so and go on only if I agree.
2. Get the latest code in its own folder. Leave every other checkout alone.

   ```
   [ -d ~/foxiper-update/.git ] || git clone https://github.com/catcude/foxiper.git ~/foxiper-update
   cd ~/foxiper-update && git status --short
   ```

   If `git status` lists anything, show me and stop. Don't discard it. Otherwise:

   ```
   git fetch origin HEAD && git checkout --detach FETCH_HEAD
   ```

3. Run `cd ~/foxiper-update/packages/foxiperRE && ./install.sh`. It needs the internet, my Applications folder and Keychain, so ask me to approve running it outside your sandbox. It prints little and can take several minutes. Wait for it.
4. **DONE:** show me its "note" lines, tell me to open the app and look for someone I know in People, and stop.
   **STOP:** do only what its "do" line says and run it once more. If it stops again, show me those lines and stop.

Never edit code or tests, change macOS security settings, use `sudo`, delete a copy of the app or its records, or print a token.

For anything other than an update, read only the part of `packages/foxiperRE/INSTALL.md` you need. To work on the code, start with `CLAUDE.md`.
