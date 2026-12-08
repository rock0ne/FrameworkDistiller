# Framework Distiller 1.1.1: CVE solutions

## New

- **A Solution button on every feed item that names a CVE.** The app first gathers the official facts:
  - CISA's KEV entry and its required action and due date;
  - NVD's record: affected and fixed versions, the weakness (CWE), the CVSS score, and patch and advisory links.
- **With an AI key** (and the TL;DR setting on AI), the AI writes, from those facts only:
  - a summary;
  - prioritised steps, with CISA's required action first;
  - fixed versions;
  - workarounds until you can patch;
  - how to spot exploitation.
  It is told never to invent version numbers, product names or links, and the note says to check the vendor advisory.
- **Offline or without a key**, the note is built from the facts on the device, and it says why the AI wasn't used.
- **Links always come from NVD and CISA, never from the AI**, so no link can be made up.
- **Saved solutions:**
  - one per CVE, shown under the item (Show solution / Redo solution);
  - all of them listed in Feeds > Saved solutions, with search;
  - **they sync to your private repo** with the rest of the library.
- A new FAQ entry explains the button.
- On Android, a missing key during a Solution request no longer pops up the key sheet; the app falls back quietly, as TL;DR does.

## Checked

- Type check is clean, and all 136 tests pass, 8 of them new. They cover:
  - reading the NVD record;
  - the offline note;
  - the AI path keeping the real links and dropping AI links;
  - the fallback when the AI fails or there's no key;
  - an error response never being used;
  - solutions syncing.
- Mutation check on a scratch copy: 11 of 11 deliberate bugs caught, after two gaps found in the first pass were closed.
- Browser preview against the real NVD record for a current KEV entry (Microsoft Exchange):
  - the note showed CVSS 9.3, CWE-79, the affected Exchange versions, patch and US Government links, and CISA's action;
  - the preview has no key, so it fell back and said so;
  - Redo replaced the saved copy;
  - search found it.
- Found and fixed during the browser check: CISA's action text could be cut mid-word (the feed item keeps 600 characters). It now ends at a full sentence and points to the KEV entry.

## Not verified yet

- An AI-written solution with your real key. The AI path is tested with a stand-in.
- The Solution button on a real phone.
