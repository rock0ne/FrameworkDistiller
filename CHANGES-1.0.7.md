# Framework Distiller 1.0.7

## New

- **Security feeds pack.** One switch in Settings adds 52 security sources: vendor research, government advisories, CISA KEV and NVD. Feeds now have:
  - category chips and search;
  - severity badges;
  - ranking that puts exploited and critical items first;
  - removal of duplicates;
  - a "manage sources" list.
- **Background security alerts (Android).** Settings > Security feeds > Background security alerts: Off, KEV, or KEV + critical NVD.
  - Checks about every 30 minutes with Android WorkManager, even when the app is closed.
  - Turning alerts on marks current items as seen, so old items never fire.
  - At most 5 alerts per check.
  - Tapping an alert opens the item in Feeds.
- **Offline quizzes.** Quizzes > "+5 from the book (offline)" makes questions from the book's own text, with no key and no connection, for any book in the library.
  - Three question types: fill the gap, which statement matches, and which part of the book.
  - Each answer quotes its source sentence.
  - Books added offline now get 10 questions straight away.
  - "Generate +5 Questions" uses AI when it can, and falls back to the book text when you are offline or the AI fails.
- Two new FAQ entries: background alerts and battery, and offline quizzes.

## Fixes made while reviewing the incoming feeds code

- The Bitdefender and Wiz feed addresses returned 404. Both are restored to working addresses.
- The Android version had dropped back to 1.0.5. It is now set to 1.0.7 (versionCode 8).
- Tapping an alert did not switch the app to Feeds. It does now.
- On Windows, the local feed proxy now accepts JSON feeds (KEV, NVD) and labels them as JSON.

## Checked

- Type check is clean, and all 109 tests pass.
- Mutation checks, done on a scratch copy:
  - Offline quiz: 8 of 9 mutations were caught. The one that survived changes nothing anyone can see.
  - Feeds: 8 of 9 were caught. The gap is merging the same CVE from KEV and NVD, which has no test of its own yet.
- On the Android emulator:
  - alerts were configured;
  - WorkManager jobs were scheduled;
  - the worker ran and returned SUCCESS;
  - the first run marked 80 existing KEV items as seen.
- Browser preview: offline quiz added 5 questions each to two books, with no errors.

## Not verified yet

- A real phone. An alert actually firing for a newly listed KEV entry.
- The Reddit sources fail (404 / 429).
- How much data the full KEV download uses on mobile data.
