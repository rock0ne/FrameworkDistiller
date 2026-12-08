# Framework Distiller 1.0.8: Windows catches up

Windows now does what the Android app learned in 1.0.6 and 1.0.7.

## New on Windows

- **Keeps running in the system tray.** Closing the window hides it, and the first time a notification says so.
  - Click the tray icon to open the app again.
  - Right-click the tray icon for Open, Play / pause reading, and Quit.
  - File > Quit (Ctrl+Q) closes the app fully.
- **Background security alerts.** The setting is in Settings > Security feeds, as on Android: KEV only, or KEV plus critical CVEs.
  - The app checks about every 30 minutes while it is open or in the tray, and shows Windows notifications.
  - It uses the same rules as Android: old items never fire, at most 5 alerts per check, exploited items first.
  - Clicking an alert brings the window back and opens the item in Feeds.
- **Media keys.** Keyboard media keys, headset buttons and the Windows media controls pause, resume and skip reading. This works for both Listen and the document reader.
- **No slowdown when minimised.** Reading aloud and alert checks run at full speed while the window is minimised or hidden.
- FAQ: a new entry about closing the window, and the alerts answer now covers Windows.

## Android

No new features. Version 1.0.8 keeps both apps on the same version. The settings hint and FAQ text now mention Windows.

## Checked

- Type check is clean, and all 116 tests pass, 7 of them new.
- Mutation check on a scratch copy: the new tests caught 8 of 8 deliberate bugs, covering:
  - the silent first run;
  - a failed download;
  - the NVD choice;
  - alert clicks delivered once;
  - tray play/pause;
  - the media button mapping;
  - background throttling;
  - close-to-tray.
- I ran the built Windows app as a test copy on its own port and data folder:
  - closing the window hid it and the app kept running;
  - `showWindow` brought it back;
  - the page sees the tray bridge and media session;
  - notifications are allowed;
  - the first alert check downloaded CISA KEV through the local proxy and recorded 80 items.

## Not verified yet

- Whether the Windows notifications actually appeared on screen. The test copy was not installed, and Windows may hold back notifications from an app that isn't installed.
- Media keys with real hardware while reading.
- The tray menu's Play / pause clicked by hand. Its code path is tested.
- Alerts only run while the app is open or in the tray. They do not start when Windows starts.
