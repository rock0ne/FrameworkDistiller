# Framework Distiller 1.0.2: second external review of 1.0.1

Scope: priority items 1–6 and the three smaller issues from the external review of 1.0.1.

Item 7 is not included. It would connect RSS articles to the digest pipeline and add more feed presets such as KEV and EPSS. That is a new feature and waits for owner approval.

All changes are backward compatible. Digests saved by 1.0.0 and 1.0.1 still open. Rebuild a digest to get the new checks.

## Digest integrity

| Review item | Fix | Files |
|---|---|---|
| 1. Partial corrections and unchecked fixes | Every body item is now checked, not a sample. That covers the point, core ideas, details, actions and watch-outs. A correction must restate every field of the item: claim and reasoning, text and exact value, action and its "when", or insight, why and how to apply it. A corrected item is sent back to the checker. It is shown as "fixed" only if that second check supports it. Otherwise it is removed, or kept and marked "not confirmed". | `src/lib/digestVerify.ts` (new), `src/lib/digestRunner.ts`, `server.ts` (`/api/digest/verify`) |
| 2. Gaps around the final brief | The brief writer is given only checked items, each with its status. Items with no checker response are kept for the reader, marked "not confirmed", and never given to the brief writer. All of these are now checked against their cited pages: TL;DR lines, "start with", purpose, approach parts and key insights. A rejected "start with" falls back to the top checked core idea. A rejected purpose falls back to the checked point. The brief input is trimmed by dropping whole entries, never by cutting JSON text. | `src/lib/digestRunner.ts`, `src/lib/digestPipeline.ts` (`fitArraysToBudget`), `server.ts` (`/api/digest/brief-pack`) |
| 3. Late chapters lost in long books | Chapter notes that do not fit in one request are condensed, not cut off at 180,000 characters. Each chapter's notes are ranked by importance. Every chapter gets its best note before any chapter gets a second one. The digest records how many notes were used, and the screen says so when the notes were condensed. | `src/lib/digestPipeline.ts` (`condenseChapterNotesForSynthesis`), `src/lib/digestRunner.ts`, `server.ts`, `src/components/BookDigestView.tsx` |
| 4. Loose quote matching | A quote must match a passage of its own length. Every number in the quote must be in that passage, and the passage may hold no number the quote lacks. Negation must match too, including a "not" just before the passage. "30 days" no longer matches "365 days", and "enable" no longer matches "do not enable". OCR word splits still match. | `src/lib/digestPipeline.ts` (`fuzzyQuoteMatchesPages`) |

Lines the check could not confirm now show "not confirmed" next to their page links in AI-built digests.

## Android feeds and speech

| Review item | Fix | Files |
|---|---|---|
| 5. Android RSS bypassed the network safeguards | Android feed fetches now refuse local and private addresses before any request. Redirects are followed by hand, and each hop is checked. Responses over 5 MB are refused. Android has no DNS lookup in the app, so host names are checked by name and IP literal only. | `src/lib/feeds.ts` (`fetchFeedNative`) |
| 6. Long sentences cut at 1,380 characters in the main reader | The reader splits a long sentence into chunks and plays every chunk before moving on. If a neural voice fails partway, the device voice continues from the chunk that failed. An over-long chunk is refused rather than silently shortened. The reader and the Listen buttons now stop each other, so only one speaks at a time. | `src/lib/speechChunks.ts` (new), `src/lib/readAloud.ts`, `src/lib/readerEngine.ts`, `src/components/DocumentReaderView.tsx` |

## Smaller issues

- **Offline coverage sample count.** It recorded every chapter as tested. It now records the chapters it actually sampled (at most 6). File: `src/lib/offlineDigest.ts`.
- **Feed refresh race.** A refresh could undo a feed removal or a "mark read" made while it ran. Results are now merged into the current state. File: `src/lib/feeds.ts` (`fetchAllFeeds`, `mergeFeedResults`), `src/components/FeedsView.tsx`.
- **Verification context cut twice.** It was cut to 4 pages × 4,500 characters, then cut again to 4,200 characters by the server. Up to 4 cited pages now share one 16,000-character budget on both sides.

## Regression evidence

- `npm test` runs 35 tests, all passing. The new test files are `tests/verification.test.ts`, `tests/feeds.test.ts` and `tests/speech.test.ts`, with a shared fake AI server in `tests/helpers/fakeDigestServer.ts`.
- `tsc --noEmit` is clean.
- Mutation check on a scratch copy: 28 bugs were put back one at a time, and the suite failed every time. They are the 10 from 1.0.1 plus these 18:
  - single-field fix accepted
  - fix shown without a second check
  - body sampled instead of checked in full
  - unchecked items given to the brief writer
  - brief lines not checked
  - synthesis notes cut off
  - note importance ignored
  - chapters filled in order instead of round-robin
  - quote number check off
  - quote negation check off
  - Android address check off
  - Android automatic redirects
  - Android size cap off
  - refresh undoes "mark read"
  - refresh brings back a removed feed
  - speech tail dropped
  - no mutual stop
  - offline sample count
- Packaged Windows server bundle, run on a spare port:
  - `/api/feed` refuses `127.0.0.1`;
  - the CISA feed loads;
  - `/api/digest/verify` accepts the new item format.
- Android emulator:
  - 1.0.2 (versionCode 3) installed over 1.0.1;
  - the saved feed refreshed through the new guarded path;
  - the native HTTP plugin returns a 301 with its Location header when redirects are turned off, so each hop is checked.

Not verified:
- a full AI digest run against a real model;
- the user's own phone;
- launching the packaged Windows app itself, because the installed copy holds the app's port.
