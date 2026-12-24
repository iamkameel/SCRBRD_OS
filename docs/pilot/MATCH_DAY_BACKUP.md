# Match-day backup on SCRBRD's Mac

**Only on the Mac SCRBRD owns and manages** (Kameel, 24 December 2026), never on
one another company manages, a personal laptop or a shared machine: whoever
manages a Mac can reach what is on it. Kameel holds its administrator password.

Take one **the evening before** each pilot match and **straight after** it.
It holds every child's records, so it stays encrypted, on your Mac only, until
the next one is checked and 30 days at the most (your decision, 24 December
2026). The long version is [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

## Set up once

1. **FileVault on:** System Settings → Privacy & Security → FileVault.
2. **Install**, in Terminal, with [Homebrew](https://brew.sh):
   ```sh
   brew install postgresql@17 gnupg node pnpm
   brew services start postgresql@17
   ```
   If the Mac will not let you install, it is the wrong Mac or the wrong account: stop, and tell the lead.
3. **Get the code** (ask the lead for help the first time), then `pnpm install`
   in its folder.
4. **Make one long passphrase** (five words or more) and save it in your
   password manager as "SCRBRD backup". Without it a backup cannot be opened,
   by anyone. The **database** password is there too, from the last reset. If it is
   lost: Supabase → the production project → Connect → Reset database password,
   save the new one, and put it in GitHub's `backup-drill` secret as well. Never
   put either in a file, an email or a chat.
5. **Keep Time Machine out of it:** System Settings → General → Time Machine →
   Options, and add the folder `scrbrd-backups` (in your home folder, once it
   exists). Otherwise old copies live on past 30 days.

## The two commands

In Terminal, in the code's folder. Run `git pull` and `pnpm install` first.

```sh
node tools/pilot/matchday-backup.mjs
```

Takes the backup. It asks for the database password, then your passphrase
twice. Nothing shows as you type; that is right. At the end it may list old
backups and ask to delete them: type `y`.

```sh
node tools/pilot/matchday-backup.mjs --restore-check ~/scrbrd-backups/scrbrd-DATE.dump.gpg
```

Proves a kept backup still opens and restores (use the file's real name). It
keeps nothing.

To try your set-up and password without copying anything, add `--dry-run` to
the first command. Do that once, days before the first match.

## What the lines mean

| Line starts | Means |
|---|---|
| ✓ | That step worked |
| ! | Read it. Something was skipped or tidied; the run goes on |
| ✗ | Something is wrong. The line says what |

| Last line | Means |
|---|---|
| `Backup done and checked: …` | All good. It shows the number of tables and rows, and where the file is |
| `Backup done but NOT checked …` | A copy is kept, but nothing proved it restores. Usually Postgres is not running: `brew services start postgresql@17`, then run it again |
| `Backup kept but the check FAILED …` | Keep it and the earlier one. Send the lines above it to the lead |
| `Restore check passed: …` | That file restores |
| `Stopped by you …` | You pressed Ctrl-C. No unencrypted copy is left |

## If it fails

**The match goes on. The paper scorebook is the record.** Nothing in this tool
changes the live system: it only reads.

- "password was refused": it is the database password, not an app sign-in.
- "could not be reached": check the internet, and that the Supabase project is
  not paused. Try again later.
- Anything else: send the lead the lines on the screen. They hold no passwords
  and no names. Keep your previous backup.

## Where things live

- Backups: `scrbrd-backups` in your home folder, encrypted. Each has a
  `.counts.json` beside it (numbers only, no names); leave it there.
- Passphrase: your password manager, never beside the files.
- Never copy a backup to email, chat, iCloud, Dropbox, OneDrive or Google
  Drive.
- The tool deletes old ones only when you run it. After the last match, delete
  the `.dump.gpg` files yourself within 30 days (set a reminder).
