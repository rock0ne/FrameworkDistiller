# Framework Distiller 1.0.6: read aloud with the screen off (Android)

Scope: read-aloud keeps going in the background and with the phone locked, so you can listen while driving. Nothing else changed. Windows is unchanged apart from the version number. Data from 1.0.5 carries over.

The design follows ReadAloud 0.8.4. Google AI Studio reviewed the first draft and fixed two bugs in it; that review was checked and accepted.

## What changed

| Change | Detail | Files |
|---|---|---|
| **Keeps playing with the screen off** | While anything reads aloud, a media-playback foreground service and a CPU wake lock keep the app running. The wake lock has a 3-hour limit and is renewed on each update. The service stops itself after 30 minutes paused. The WebView keeps important priority while it cannot be seen. | `PlaybackService.java` (new), `PlaybackPlugin.java` (new), `MainActivity.java`, `AndroidManifest.xml` |
| **Lock screen, notification, car and headset controls** | A media notification shows Back, Play/Pause and Forward. The same buttons work from the lock screen, Bluetooth car kits and headsets. In the document reader they skip by sentence; for Listen buttons they skip by part. | `src/lib/phonePlayback.ts` (new), `src/lib/readAloud.ts`, `src/components/DocumentReaderView.tsx` |
| **One player at a time** | Buttons go to whichever player is active. A pause or stop from another player does not take over the notification (fix from the review). Previous from Part 2 goes back to Part 1 instead of stopping, and skipping past the last part ends the notification (fix from the review). A paused Listen shows "Part X of Y". | `src/lib/phonePlayback.ts`, `src/lib/readAloud.ts` |
| **FAQ** | "Does it keep reading with the screen off?" with the battery setting to use if Android still stops it. | `src/components/FaqView.tsx` |

## Regression evidence

- `npm test` runs 87 tests, all passing. The 9 new tests are in `tests/review106.test.ts`.
- The type check is clean.
- Mutation check on a scratch copy: 4 of 5 deliberate breaks were caught. The one missed would make a paused Listen resume from the start of the text; the test only pauses on Part 1, where both give the same result.
- On the emulator, 1.0.6 installed over 1.0.5. Starting playback put `PlaybackService` in the foreground with the media-playback type, notification 4701 on the "reading" channel with 3 buttons. Sending a stop closed the service.

## Not verified

- Listening with the screen locked on a real phone, and the car and headset buttons. The emulator cannot lock-test audio, and it cannot run the native voice.

## Downloads

| File | Size |
|---|---|
| FrameworkDistiller-1.0.6.apk | 397,606,932 B |
| FrameworkDistiller-Setup-1.0.6.exe | 485,005,848 B |
| FrameworkDistiller-Portable-1.0.6.exe | 474,903,412 B |

SHA-256 sums are in `SHA256SUMS.txt`.
