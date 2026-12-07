# Framework Distiller 1.0.3: external review of 1.0.2 (commit 572db2b)

Scope: the four main findings and three smaller issues from the review of 1.0.2. 1.0.2 was never released. This version replaces it, so 1.0.2 has no release or installers.

All changes are backward compatible. Digests saved by earlier versions still open. Rebuild a digest to get the new checks.

## Main findings

| Review finding | Fix | Files |
|---|---|---|
| 1. The condenser could leave whole chapters out | **Reserve first.** Every chapter gets one note before any chapter gets a second. A chapter starts with its best note. While the notes do not fit, the chapter holding the largest reserved note switches to its best smaller note. **Last resort.** A chapter is left out only when every chapter is already on its smallest note and they still do not fit. Left-out chapters are named in the digest. **Spare room.** Any space left over is shared round-robin. **Notice.** It now gives the chapter count as represented of total and lists any chapters left out. It also says that exceptions, warnings and exact values in left-out notes may be missing. | `src/lib/digestPipeline.ts` (`condenseChapterNotesForSynthesis`), `src/types.ts`, `src/components/BookDigestView.tsx` |
| 2. Some summary fields skipped verification | **Chapter map.** Each chapter's description and summary are checked together, against up to 4 pages spread across that chapter. If the check rejects them, both are removed. The chapter title and pages stay, with "Description removed: the page check did not support it." **Limits.** The summary writer now gives pages for limits the book states itself, and those limits are checked. A book-stated limit with no page is shown as "no source page". **Labelled, not checked.** "What you can do after reading" and beyond-the-book limits are interpretation, and are labelled as the digest's interpretation on screen, in Listen and in Copy. | `src/lib/digestRunner.ts`, `src/lib/digestPipeline.ts`, `server.ts` (`/api/digest/brief-pack`), `src/types.ts`, `src/components/BookDigestView.tsx` |
| 3. Quote matching accepted changed values and instructions | **Tokens.** Text is split into words, numbers and operators. Decimal points, signs and comparison operators stay part of their token, so "1.5" is not "15", "-20" is not "20", and "<" is not ">". **Protected tokens.** Numbers, operators and negations must match exactly and in the same position, so swapping which number goes with which action fails. Changing which clause is negated also fails. **Tolerated.** Line breaks, spacing, OCR word splits, words hyphenated across a line, thousands separators and small misreads of ordinary words still match. **Uncertain stays uncertain.** A quote that only loosely resembles the page does not pass. | `src/lib/digestPipeline.ts` (`quoteMatchTokens`, `fuzzyQuoteMatchesPages`) |
| 4. Confidence warnings were lost in audio and copy | **Listen.** The "not confirmed", "no source page" and "check the page" badges are now read aloud with their line, as a short full phrase. **Copy.** Copy TL;DR and Copy Digest write the same phrases next to each line. | `src/lib/digestConfidence.ts` (new), `src/lib/readAloud.ts` (`data-speak-as`), `src/components/BookDigestView.tsx` |

## Smaller issues

- **Trailing-dot local names.** Names such as `localhost.` and `router.local.` are now refused, both directly and as a redirect target on Android. File: `src/lib/safeFetch.ts`.
- **One-character corrections.** A correction such as an exact value going from "1" to "0" is now accepted, and it is re-checked like any other correction. File: `src/lib/digestVerify.ts`.
- **Counts match the screen.** The point, start line or purpose is sometimes rejected but kept, because there is no checked line to replace it. It is then counted as shown-but-unconfirmed, not removed. A new count, `rejectedKeptCount`, separates "checked and rejected" from "not checked". Files: `src/lib/digestVerify.ts`, `src/lib/digestRunner.ts`, `src/types.ts`.

## Regression evidence

- `npm test` runs 50 tests, all passing. The 15 new ones are in `tests/review102.test.ts`:
  - the review's own condenser cases (3 chapters, and 100 chapters at the real budget), plus a tight budget where each chapter must keep its most important note;
  - its quote table, plus a table of harmless extraction differences that must still match;
  - fabricated chapter descriptions, chapter summaries and limits;
  - speech text and copy text;
  - trailing-dot names;
  - a one-character correction;
  - counts compared with what the reader sees.
- `tsc --noEmit` is clean.
- Mutation check on a scratch copy: 45 bugs were put back one at a time, and the suite failed every time. They are the earlier 1.0.1 and 1.0.2 regressions still in the code, plus these 21 for this review:
  - **Chapter notes:** no smaller-note swap; left-out chapters not named; a notice that claims all chapters; importance ignored when reserving.
  - **Summary fields:** chapter map not checked; chapter summary not checked; book limits not checked; "after reading" not labelled.
  - **Quote matching:** numbers not protected; a negation just before the quote ignored; sign dropped; operators dropped; protected tokens ignored in the aligned check; technical quotes sent down the loose path.
  - **Listen and Copy:** badges silent in Listen; copy drops confidence; the "not confirmed" badge silenced.
  - **Smaller fixes:** trailing dot kept; a one-character fix refused; a kept point counted as removed; a kept purpose counted as removed.
- One planned mutation was dropped because it changes nothing: removing decimal handling from the tokenizer still splits "1.5" into "1" and "5", which never matches "15".

Not verified:
- a full AI digest run against a real model or real books;
- the user's own phone;
- playback of the spoken warnings through a real voice.
