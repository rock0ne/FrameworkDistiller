# Framework Distiller 1.1.2: free public edition

This is the free download. Everything stays on your device: there is no sign-in and no cloud sync.

## Changed

- **Sign-in and cloud sync are removed from the public download.** Versions 1.1.0 and 1.1.1 had them by mistake; those two releases are withdrawn, and this one replaces them.
- Everything else from 1.1.1 stays:
  - the CVE Solution button, with solutions saved on this device under Feeds > Saved solutions;
  - offline quizzes, security feeds and alerts;
  - the Windows tray and media keys.
- The FAQ no longer mentions sync.
- Updating from 1.1.0 or 1.1.1 keeps your library. If you had connected sync, the app simply stops syncing; nothing on the device is deleted.

## Checked

- Type check is clean and all 126 tests pass, 2 of them new: the public edition has no sign-in or sync code, and the app reaches those parts only through the edition switch.
- Searched the built Windows and Android files: they contain no sync code.

## Not verified yet

- Installing over 1.1.1 on a real phone.
