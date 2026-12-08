// 1.0.6: read-aloud keeps going with the screen off on Android, with lock-screen, notification,
// car and headset controls for both Listen buttons and the document reader.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  createPhonePlayback,
  setPhonePlaybackBridgeForTest,
  type PlaybackBridge,
  type PlaybackState,
} from '../src/lib/phonePlayback.ts';
import {
  listenTitle,
  readAloud,
  setReadAloudSpeakerForTest,
  stopReadAloud,
  subscribeReadAloud,
} from '../src/lib/readAloud.ts';
import { chunksForListening, claimSpeech } from '../src/lib/speechChunks.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeBridge() {
  const updates: Array<{ state: PlaybackState; title: string; detail: string }> = [];
  const listeners: Array<(e: { action: string }) => void> = [];
  let focusCalls = 0;

  const bridge: PlaybackBridge = {
    update: async (o) => {
      updates.push(o);
    },
    takeAudioFocus: async () => {
      focusCalls++;
      return { granted: true };
    },
    addListener: (_event, fn) => {
      listeners.push(fn);
      return Promise.resolve({ remove: () => undefined });
    },
  };

  return {
    bridge,
    updates,
    focusCalls: () => focusCalls,
    press: (action: string) => {
      for (const fn of listeners) fn({ action });
    },
  };
}

// ---------- phonePlayback ----------

test('phonePlayback: only changes are sent, and empty titles fall back to the app name', () => {
  const f = fakeBridge();
  const p = createPhonePlayback(f.bridge);

  p.report('reader', 'stopped', '');
  assert.equal(f.updates.length, 0);

  p.report('reader', 'playing', 'Blue Team Handbook', 'Chapter 1');
  p.report('reader', 'playing', 'Blue Team Handbook', 'Chapter 1');
  assert.equal(f.updates.length, 1);
  assert.deepEqual(f.updates[0], { state: 'playing', title: 'Blue Team Handbook', detail: 'Chapter 1' });

  p.report('reader', 'playing', 'Blue Team Handbook', 'Chapter 2');
  assert.equal(f.updates.length, 2);
  assert.equal(f.updates[1].detail, 'Chapter 2');

  p.report('reader', 'paused', '   ', 'Chapter 2');
  assert.equal(f.updates.length, 3);
  assert.deepEqual(f.updates[2], { state: 'paused', title: 'Framework Distiller', detail: 'Chapter 2' });

  p.report('reader', 'stopped', '');
  p.report('reader', 'stopped', '');
  assert.equal(f.updates.length, 4);
  assert.equal(f.updates[3].state, 'stopped');
  assert.equal(p.owner(), null);
});

test('phonePlayback: audio focus is taken when playing starts, resumes, or switches player', () => {
  const f = fakeBridge();
  const p = createPhonePlayback(f.bridge);

  p.report('reader', 'playing', 'Doc', 'Part 1');
  assert.equal(f.focusCalls(), 1);
  p.report('reader', 'playing', 'Doc', 'Part 2');
  assert.equal(f.focusCalls(), 1);
  p.report('reader', 'paused', 'Doc', 'Part 2');
  assert.equal(f.focusCalls(), 1);
  p.report('reader', 'playing', 'Doc', 'Part 2');
  assert.equal(f.focusCalls(), 2);
  p.report('listen', 'playing', 'Summary', 'Part 1 of 2');
  assert.equal(f.focusCalls(), 3);
});

test('phonePlayback: media buttons go to the current owner and ignore unknown actions', () => {
  const f = fakeBridge();
  const p = createPhonePlayback(f.bridge);
  const log: string[] = [];
  const rec = (who: string) => ({
    play: () => log.push(`${who}:play`),
    pause: () => log.push(`${who}:pause`),
    next: () => log.push(`${who}:next`),
    previous: () => log.push(`${who}:previous`),
  });

  const offListen = p.register('listen', rec('listen'));
  p.register('reader', rec('reader'));

  f.press('play');
  assert.deepEqual(log, []);

  p.report('listen', 'playing', 'Brief');
  f.press('pause');
  f.press('play');
  f.press('next');
  f.press('previous');
  f.press('unknown-action');
  assert.deepEqual(log, ['listen:pause', 'listen:play', 'listen:next', 'listen:previous']);

  log.length = 0;
  p.report('reader', 'playing', 'Book', 'Intro');
  f.press('next');
  f.press('previous');
  assert.deepEqual(log, ['reader:next', 'reader:previous']);

  log.length = 0;
  p.report('reader', 'stopped', '');
  f.press('play');
  assert.deepEqual(log, []);

  offListen();
  p.report('listen', 'playing', 'Brief');
  f.press('pause');
  assert.deepEqual(log, []);
});

test('phonePlayback: a stop or pause from another player is ignored', () => {
  const f = fakeBridge();
  const p = createPhonePlayback(f.bridge);
  let listenPaused = 0;
  p.register('listen', {
    play: () => undefined,
    pause: () => {
      listenPaused++;
    },
    next: () => undefined,
    previous: () => undefined,
  });

  p.report('listen', 'playing', 'CVE Alert', 'Part 1 of 2');
  assert.equal(p.owner(), 'listen');
  assert.equal(f.updates.length, 1);

  p.report('reader', 'stopped', '');
  p.report('reader', 'paused', 'Book', 'Chapter 1');
  assert.equal(p.owner(), 'listen');
  assert.equal(f.updates.length, 1);

  f.press('pause');
  assert.equal(listenPaused, 1);
});

// ---------- Listen (readAloud) with fake bridge ----------

test('Listen: pause, resume, next and previous work through the media buttons', async () => {
  const f = fakeBridge();
  setPhonePlaybackBridgeForTest(f.bridge);

  const spoken: string[] = [];
  const pending: Array<() => void> = [];
  setReadAloudSpeakerForTest(
    (chunk, signal) =>
      new Promise<void>((resolve) => {
        spoken.push(chunk);
        if (signal.aborted) {
          resolve();
          return;
        }
        const done = () => {
          signal.removeEventListener('abort', done);
          resolve();
        };
        signal.addEventListener('abort', done, { once: true });
        pending.push(done);
      }),
  );

  const text = [
    'First sentence explains the core detection rule for suspicious scheduled tasks created right after a local logon.',
    'Second sentence covers how analysts verify the parent process tree, command line arguments, and service binary hashes before isolating the host.',
    'Third sentence describes validating persistence across registry run keys, WMI subscriptions, and scheduled task XML definitions on disk.',
    'Fourth sentence summarizes containment steps, credential rotation, and post-incident review notes for the operations team.',
    'Fifth sentence reminds responders to preserve volatile telemetry and timeline evidence before rebooting any affected endpoint.',
  ].join(' ');
  const total = chunksForListening(text).length;
  assert.ok(total >= 3, `expected at least 3 chunks, got ${total}`);

  let currentId: string | null = null;
  const unsub = subscribeReadAloud((id) => {
    currentId = id;
  });

  try {
    void readAloud('item-1', text);
    await tick();
    assert.equal(currentId, 'item-1');
    assert.equal(f.focusCalls(), 1);
    assert.deepEqual(f.updates.at(-1), { state: 'playing', title: listenTitle(text), detail: `Part 1 of ${total}` });
    assert.equal(spoken.length, 1);

    f.press('pause');
    await tick();
    assert.equal(currentId, null);
    assert.deepEqual(f.updates.at(-1), { state: 'paused', title: listenTitle(text), detail: `Part 1 of ${total}` });

    f.press('play');
    await tick();
    assert.equal(currentId, 'item-1');
    assert.equal(f.focusCalls(), 2);
    assert.deepEqual(f.updates.at(-1), { state: 'playing', title: listenTitle(text), detail: `Part 1 of ${total}` });
    assert.equal(spoken.length, 2);
    assert.equal(spoken[1], spoken[0], 'resume speaks the same part again');

    f.press('next');
    await tick();
    assert.equal(currentId, 'item-1');
    assert.deepEqual(f.updates.at(-1), { state: 'playing', title: listenTitle(text), detail: `Part 2 of ${total}` });

    f.press('previous');
    await tick();
    assert.equal(currentId, 'item-1');
    assert.deepEqual(f.updates.at(-1), { state: 'playing', title: listenTitle(text), detail: `Part 1 of ${total}` });

    for (let step = 1; step < total; step++) {
      f.press('next');
      await tick();
    }
    assert.equal(f.updates.at(-1)?.detail, `Part ${total} of ${total}`);
    f.press('next');
    await tick();
    assert.equal(currentId, null);
    assert.equal(f.updates.at(-1)?.state, 'stopped');

    void readAloud('item-2', text);
    await tick();
    assert.equal(currentId, 'item-2');
    claimSpeech('reader');
    await tick();
    assert.equal(currentId, null);
    assert.equal(f.updates.at(-1)?.state, 'stopped');
  } finally {
    unsub();
    stopReadAloud();
    setReadAloudSpeakerForTest(null);
    setPhonePlaybackBridgeForTest(null);
    while (pending.length) pending.shift()!();
  }
});

// ---------- wiring ----------

test('AndroidManifest declares PlaybackService and the screen-off permissions', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.PlaybackService"/);
  assert.match(manifest, /android:foregroundServiceType="mediaPlayback"/);
  assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE"/);
  assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE_MEDIA_PLAYBACK"/);
  assert.match(manifest, /android\.permission\.WAKE_LOCK"/);
});

test('MainActivity registers PlaybackPlugin, keeps NativeVoicePlugin, and raises WebView priority', () => {
  const main = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/MainActivity.java');
  assert.match(main, /registerPlugin\(PlaybackPlugin\.class\)/);
  assert.match(main, /registerPlugin\(NativeVoicePlugin\.class\)/);
  assert.match(main, /RENDERER_PRIORITY_IMPORTANT/);
});

test('PlaybackPlugin and PlaybackService wire the media session, foreground type, wake lock and focus', () => {
  const plugin = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/PlaybackPlugin.java');
  assert.match(plugin, /@CapacitorPlugin\(name = "Playback"\)/);
  assert.match(plugin, /public void update\(/);
  assert.match(plugin, /public void takeAudioFocus\(/);
  assert.match(plugin, /AUDIOFOCUS_GAIN/);

  const service = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/PlaybackService.java');
  assert.match(service, /FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK/);
  assert.match(service, /PARTIAL_WAKE_LOCK/);
  assert.match(service, /new MediaSession\(/);
  assert.match(service, /new Notification\.MediaStyle\(/);
  assert.match(service, /IDLE_STOP_MS/);
});

test('DocumentReaderView registers reader media handlers in refs and reports playback state', () => {
  const reader = read('src/components/DocumentReaderView.tsx');
  assert.match(reader, /import \{ phonePlayback \} from '\.\.\/lib\/phonePlayback'/);
  assert.match(reader, /mediaHandlersRef\.current\s*=/);
  assert.match(reader, /phonePlayback\(\)\.register\('reader'/);
  assert.match(reader, /phonePlayback\(\)\.report\('reader',\s*'playing',\s*doc\.title/);
  assert.match(reader, /phonePlayback\(\)\.report\('reader',\s*'paused',\s*doc\.title/);
  assert.match(reader, /phonePlayback\(\)\.report\('reader',\s*'stopped',\s*''\)/);
});
