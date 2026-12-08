// Read-aloud with the screen off on Android (1.0.6), as ReadAloud does it. The web side still
// plays every clip. It tells the native Playback plugin what it is reading and whether it plays,
// which keeps a media-playback foreground service and a CPU wake lock running, so Android does
// not freeze the app when the screen locks. The lock screen, notification, car and headset
// buttons come back as "media" events and go to whichever player last reported.
//
// Off Android (Windows, the browser) everything here does nothing.
import { Capacitor, registerPlugin } from '@capacitor/core';

export type MediaAction = 'play' | 'pause' | 'next' | 'previous';
export type PlaybackState = 'playing' | 'paused' | 'stopped';

export interface MediaHandlers {
  play: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
}

export interface PlaybackBridge {
  update(o: { state: PlaybackState; title: string; detail: string }): Promise<void>;
  takeAudioFocus(): Promise<unknown>;
  addListener(event: 'media', fn: (e: { action: string }) => void): Promise<unknown> | unknown;
}

export interface PhonePlayback {
  /** The player `owner` is now in `state`. Its handlers then receive the media buttons. */
  report(owner: string, state: PlaybackState, title: string, detail?: string): void;
  /** Registers a player's handlers for the media buttons; returns an unregister function. */
  register(owner: string, handlers: MediaHandlers): () => void;
  /** Test hook. */
  owner(): string | null;
}

const ACTIONS = new Set<MediaAction>(['play', 'pause', 'next', 'previous']);

export function createPhonePlayback(
  bridge: PlaybackBridge | null,
  initialHandlers?: ReadonlyMap<string, MediaHandlers>,
): PhonePlayback {
  const handlers = new Map<string, MediaHandlers>(initialHandlers);
  let current: string | null = null;
  let last: { state: PlaybackState; title: string; detail: string } | null = null;

  if (bridge) {
    void Promise.resolve(
      bridge.addListener('media', (e) => {
        const action = e?.action as MediaAction;
        if (!current || !ACTIONS.has(action)) return;
        handlers.get(current)?.[action]();
      }),
    ).catch(() => undefined);
  }

  return {
    report(owner, state, title, detail = '') {
      // Another player that pauses or stops does not disturb the one now active.
      if (state !== 'playing' && current !== null && current !== owner) return;
      // Nothing is active, so an idle stop (e.g. an unused reader unmounting) is ignored.
      if (state === 'stopped' && current === null) return;
      if (state === 'playing') {
        if (current !== owner || last?.state !== 'playing') void bridge?.takeAudioFocus().catch(() => undefined);
        current = owner;
      } else if (current === null) {
        current = owner;
      }
      const next = { state, title: title.trim() || 'Framework Distiller', detail };
      // Sentence by sentence the reader reports the same thing again; send only changes.
      if (last && last.state === next.state && last.title === next.title && last.detail === next.detail) return;
      last = next;
      if (state === 'stopped') {
        current = null;
        last = null;
      }
      void bridge?.update(next).catch(() => undefined);
    },
    register(owner, h) {
      handlers.set(owner, h);
      return () => {
        if (handlers.get(owner) === h) handlers.delete(owner);
      };
    },
    owner: () => current,
  };
}

let shared: PhonePlayback | null = null;
const sharedHandlers = new Map<string, MediaHandlers>();

function wrapShared(inner: PhonePlayback): PhonePlayback {
  return {
    report: (owner, state, title, detail) => inner.report(owner, state, title, detail),
    register(owner, h) {
      sharedHandlers.set(owner, h);
      const off = inner.register(owner, h);
      return () => {
        if (sharedHandlers.get(owner) === h) sharedHandlers.delete(owner);
        off();
      };
    },
    owner: () => inner.owner(),
  };
}

/** The app-wide instance: native on Android, inert elsewhere. */
export function phonePlayback(): PhonePlayback {
  if (!shared) {
    shared = wrapShared(
      createPhonePlayback(
        Capacitor.getPlatform() === 'android' ? registerPlugin<PlaybackBridge>('Playback') : null,
        sharedHandlers,
      ),
    );
  }
  return shared;
}

/** Test hook: swaps the bridge on the app-wide instance while keeping registered players. */
export function setPhonePlaybackBridgeForTest(bridge: PlaybackBridge | null): PhonePlayback {
  shared = wrapShared(createPhonePlayback(bridge, sharedHandlers));
  return shared;
}
