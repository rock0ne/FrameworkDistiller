# Framework Distiller 1.0.4: acceptance-testing feedback on 1.0.3

Scope: the six points raised while acceptance testing the 1.0.3 release. Nothing else changed.

All changes are backward compatible. Documents, digests, feeds and settings from 1.0.3 carry over.

| Feedback | Change | Files |
|---|---|---|
| 1. Listen takes too long to play | **One request at a time.** The offline voice runs on one CPU thread. Before, Listen sent the next two parts to it before the part you were waiting for, so the first audio waited for about three parts. Now requests go to the voice in order, one at a time, and the first part is asked for first. **Stop clears the queue.** A part whose Listen was stopped is dropped before it reaches the voice. **Short first part.** A long first sentence is split so that speaking starts sooner. **Warm-up.** The offline voice loads in the background about 3 seconds after the app opens. You can turn this off in Settings. | `src/lib/kokoro/kokoroClient.ts`, `src/lib/speechChunks.ts` (`chunksForListening`), `src/lib/readAloud.ts`, `src/components/DocumentReaderView.tsx`, `src/App.tsx` |
| 2. The key button covers Dashboard on the bottom bar | **Removed.** The floating key button is gone. Keys now open from **Settings > AI provider & API keys**. The Android key sheet and the Windows key window are reused. | `mobile/bootstrap.ts`, `desktop/src/app-preload.cjs` (new), `desktop/src/main.mjs`, `desktop/build-desktop.mjs`, `src/lib/appSettings.ts` |
| 3. TL;DR option for RSS feeds | **TL;DR button.** Each feed item has a TL;DR button, and you can redo the TL;DR or go back to the summary. The app fetches the article through the same guarded path as feeds, which refuses local or private addresses, checks every redirect and caps the size at 5 MB. It then gives three short lines. **AI mode.** The AI provider writes the lines from the article text only, and keeps product names, versions and CVE IDs as written. **On-device mode.** Offline, without a key, or when "This device only" is chosen, the app picks the article's own three most useful sentences, in article order. **Label.** Each TL;DR says which mode wrote it and whether it came from the article or from the feed summary. **Listen.** Listen reads the TL;DR when there is one. The mode is set on the Feeds page and in Settings. | `src/lib/feedTldr.ts` (new), `src/lib/feeds.ts`, `server.ts` (`/api/article`, `/api/feed/tldr`), `src/components/FeedsView.tsx` |
| 4. Pin to and unpin from the bottom bar | **Your choice of items.** The phone's bottom bar shows up to 5 pinned items, which can be pages or documents, plus **More**. **More.** It lists every page and document with Pin or Unpin. **Reorder.** Settings > Bottom bar reorders the pins. **Clean-up.** Pins for deleted documents are removed. | `src/lib/navPins.ts` (new), `src/components/MoreSheet.tsx` (new), `src/components/navMeta.ts` (new), `src/App.tsx` |
| 5. A Settings page | **One page.** Settings covers AI provider and keys, bottom bar pins, read-aloud voice and speed, voice warm-up, feed TL;DR mode, auto-refresh and notifications, theme, and the app version. On Windows, Settings and FAQ are in the side bar. | `src/components/SettingsView.tsx` (new), `src/lib/appSettings.ts` (new), `vite.config.ts`, `vite.android.config.ts` |
| 6. FAQ | **Short answers** on keys, where data is kept, why Listen may pause the first time, "not confirmed", digest depths, feed TL;DR, pinning, and Android compared with Windows. | `src/components/FaqView.tsx` (new) |

## Found while checking on the emulator

- **The bottom bar was pushed off screen on narrow phones.** The document header's buttons (Read Document, Export MD, Re-Distill Lens, delete) could not wrap, so the page was wider than the screen (444 px on a 411 px phone). The phone then laid out a taller page, and the fixed bar sat below the visible area. The buttons now wrap, and the app clips sideways overflow so it cannot widen the page again. Files: `src/components/DocumentWorkbench.tsx`, `src/components/BookDigestView.tsx`, `src/App.tsx`.
- **The on-device TL;DR repeated the headline.** Headings and the title itself are no longer picked as TL;DR lines. File: `src/lib/feedTldr.ts`.

## Regression evidence

- `npm test` runs 64 tests, all passing. The 14 new tests are in `tests/review104.test.ts`. They cover:
  - Listen chunking;
  - the voice queue's order and stopping;
  - the key button's removal;
  - pins;
  - article text extraction;
  - the on-device TL;DR;
  - the AI TL;DR and its fallbacks;
  - Listen reading the TL;DR;
  - a refresh keeping TL;DRs.
- **Mutation check.** It was run on a scratch copy, never in the repository. Each of 17 new behaviours was broken in turn, and the tests failed every time. One more mutation, the queue's own skip of stopped requests, cannot change behaviour, because a stop already removes the request from the queue. It was dropped as equivalent.
- `tsc --noEmit` is clean.
- **On the Android emulator** (1080 × 2400):
  - the bottom bar shows, and the key button is gone;
  - More pins and unpins, and refuses a sixth pin with a message;
  - Settings opens the key sheet;
  - a TL;DR was made from a live SANS ISC article, using the on-device fallback because no key was set.

## Not verified

- **Listen timing.** It has not been measured on a real phone. The emulator has no audio timing that reflects a real device.
- **AI TL;DR.** It has not been run against a live AI key in this build.
