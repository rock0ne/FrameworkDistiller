# Framework Distiller 1.0.1: review Phase 1 (P0 integrity and security)

Scope: the P0 items from the external technical review of `v1-app` commit 54d967f.
The P1 items are not included: reading budgets, personal relevance, RSS through the digest, KEV/EPSS, audio cache, background playback.
All changes are backward compatible. New fields are optional, and digests and documents saved by 1.0.0 still open.

## Integrity fixes

| Review item | Fix | Files |
|---|---|---|
| P0-1: silent 600-page PDF cut-off | The cap is removed in the browser and server parsers. The server's 120-section text cap is also removed. Each import now records an extraction manifest: total pages, pages read, and pages with no readable text. The digest shows a notice naming the unread pages. | `src/lib/clientParser.ts`, `server.ts`, `src/lib/extraction.ts` (new), `src/types.ts`, `src/components/IngestModal.tsx`, `src/components/BookDigestView.tsx` |
| P0-2: chapters cut at 75,000 characters, while the full page list was still sent as valid | Long chapters are now read in several requests. Each request is sent only the pages it contains. Pages that fall between or after the model's chapters get their own chapter. | `src/lib/digestPipeline.ts` (`chunkPagesWithMarkers`, `normalizeAndSplitChapters`), `src/lib/digestRunner.ts` |
| P0-3: coverage scored 100% when there were zero questions, and only 5 chapters were sampled | Zero questions now shows "Coverage not assessed", and the refinement loop does not run. Up to 8 chapters are sampled, and the screen says how many of the total were tested. | `src/lib/digestRunner.ts`, `src/types.ts`, `src/components/BookDigestView.tsx` |
| P0-4: made-up page citations | Lines with no valid source page are shown as "no source page" instead of being given page 1. A line borrows pages only when it also borrows that item's text. An empty quote no longer passes the check. Very short quotes must match as whole words. | `src/lib/digestPipeline.ts`, `server.ts` (chapter-notes), `src/components/BookDigestView.tsx` |
| P0-5: summaries written before verification | The order is now: Stage 2, then verify the body, then write the TL;DR, summary and insights from the verified body, then verify the key insights. Claims that were removed never reach the brief. | `src/lib/digestRunner.ts` |
| P0-6: offline build claimed model verification | Offline digests record `method: 'deterministic'`, with 0 model-checked and every item marked unverified, and are labelled "Not AI-checked". The coverage score is taken before the missed facts are added back. | `src/lib/offlineDigest.ts`, `src/components/BookDigestView.tsx` |

## Security fixes

| Review item | Fix | Files |
|---|---|---|
| Fake SHA-256 fallback | A real SHA-256 is written in plain JS for when Web Crypto is unavailable. File pins always hash the whole file. | `src/lib/sha256.ts` (new), `src/lib/db.ts`, `src/lib/clientParser.ts` |
| Redirect validation in the official-URL import, and SSRF in `/api/feed` | Redirects are followed by hand, and every hop is checked against the allowlist and for private, loopback or link-local addresses (including names that resolve to those addresses). A streaming size cap applies. | `src/lib/safeFetch.ts` (new), `server.ts`, `mobile/shims/dns.ts` (new), `vite.android.config.ts` |
| Android API keys in localStorage | Keys are encrypted with AES-GCM using a key held in the Android Keystore. Keys saved by 1.0.0 are moved on first launch and deleted from localStorage. | `android/.../SecureKeysPlugin.java` (new), `MainActivity.java`, `mobile/bootstrap.ts` |
| Windows plain-text key fallback | If Windows encryption is unavailable, saving a key is refused with a message. Plain-text keys left by older builds are re-encrypted at start-up. | `desktop/src/main.mjs`, `desktop/src/key.html` |

The review's other security items are not in this release: the monolithic IndexedDB snapshot, silent DB write failures, and cost controls.

Known limit: the DNS check and the fetch each resolve the host separately. A DNS-rebinding attacker could therefore return a public address to the check and a private address to the fetch. The Android build has no DNS API, so it only checks names and IP literals.

## Regression evidence

- `npm test` runs `node --import tsx --test tests/*.test.ts`: 19 tests, all passing.
- `npm run lint` (`tsc --noEmit`) is clean.
- Mutation check on a scratch copy: each of 10 old bugs was put back one at a time, and the suite failed every time. The bugs were:
  - the 600 cap
  - the empty-quote bypass
  - 100% coverage with zero questions
  - writing the brief before verification
  - offline items marked "supported"
  - the fake SHA fallback
  - allowlist checked on the final URL only
  - no private-address check
  - invented page 1
  - dropped chapter gaps
- Live checks on the dev server and on the packaged Windows server bundle:
  - a 650-page PDF with 3 blank pages gives 647 sections and lists unreadable pages 5, 300 and 640;
  - `/api/feed` refuses 127.0.0.1, localhost, 169.254.169.254 and file: addresses;
  - the CISA feed still loads.
- Android emulator: 1.0.1 installed over the earlier build.
  - A key in localStorage moved into the Keystore-backed store, and localStorage was cleared.
  - Only ciphertext is on disk.
  - The key still decrypts after a restart.
