# Framework Distiller 1.1.0: private cloud sync

Windows and Android now stay in step through **your own private GitHub repo**.

## What syncs

- **Books, with their full text**, so a book added on Windows can be read and heard in full on the phone.
  - Original PDFs are not uploaded; keep them in OneDrive.
  - Reading place, notes, flags and Q&A for each book sync separately from its text. Moving through a book sends a few hundred bytes, not the whole book.
- Flashcards, quiz questions and progress, mistakes, the knowledge map, study logs, goals and the diagnostic.
- Feed settings and your own feeds. Each device keeps its own refresh times.

## How to set it up (once per device)

1. On GitHub, create an **empty private repo**, for example `fd-sync`.
2. Create a **fine-grained token**:
   - Repository access: only that repo.
   - Permissions: **Contents: Read and write**.
   - Keep it in your password manager.
3. In the app, open Settings > Cloud sync (GitHub) and enter:
   - the repo (`yourname/fd-sync`);
   - the token;
   - a **passphrase** of at least 12 characters, also kept in your password manager;
   - a name for the device.
4. Do the same on the other device, with the same repo, token and passphrase.

## Security

- Everything is encrypted on the device before upload: AES-256-GCM, with a key made from your passphrase by PBKDF2-SHA256 (310,000 rounds). GitHub only sees scrambled files.
- File names are hashes, so titles and IDs don't show.
- The app refuses a public repo.
- The token and passphrase are stored encrypted: by Windows on a PC, and with the Android Keystore on a phone. They are never kept in plain app storage.
- If you lose the passphrase, the synced copy can't be opened. Each device's own library is unaffected.

## How it merges

- Sync runs at start, about 20 seconds after a change, every 15 minutes, when the connection comes back, and from **Sync now**.
- Items are merged one by one:
  - a change on one side is taken;
  - a deletion is passed on;
  - an edit beats a deletion;
  - if the same item changed on both devices, the newer change is kept and the other is listed in Settings, with Save other copy and Dismiss.
- A device's very first sync keeps the repo's copy for items both sides already have.
- Each sync is one commit in the repo, labelled with the device name.

## Checked

- Type check is clean, and all 128 tests pass, 12 of them new. Two simulated devices sync through an in-memory stand-in for GitHub, covering:
  - full-text books and reading place arriving on the phone;
  - a reading-place move uploading one small file;
  - deletes;
  - clashes in both directions;
  - the first-sync rule;
  - no plain text or titles in the repo;
  - a wrong passphrase, a public repo or a short passphrase being refused;
  - secrets kept out of plain storage;
  - edits made during a sync being kept;
  - another device committing at the same moment.
- Mutation check on a scratch copy: the tests caught 14 of 14 deliberate bugs.
- Browser preview: the Settings section shows and refuses a short passphrase before contacting GitHub.
- Android emulator:
  - the app can reach the GitHub API (it returned 401 for a dummy token);
  - the secure store round-trips sync secrets;
  - deriving the passphrase key takes about 0.35 seconds.

## Not verified yet

- A sync against a real GitHub repo. That needs your repo and token; I never see the token.
- Very large libraries: the first upload of many books runs as one commit, sent in parts of about 8 MB.
- "Save other copy" for a clash may not download on Android. Dismiss works.
