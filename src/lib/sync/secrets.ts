// Where the sync token and passphrase are kept (1.1.0): never in plain localStorage.
//   Android: the SecureKeys plugin (AES-GCM, key held in the Android Keystore)
//   Windows: the desktop shell, encrypted with Windows DPAPI (Electron safeStorage)
//   Browser preview: this tab's session only
import { Capacitor, registerPlugin } from '@capacitor/core';

interface SecureKeysPlugin {
  getAll(): Promise<{ values: Record<string, string> }>;
  set(opts: { name: string; value: string }): Promise<void>;
  remove(opts: { name: string }): Promise<void>;
}

interface DesktopSecrets {
  secretGet?: (name: string) => Promise<string | null>;
  secretSet?: (name: string, value: string) => Promise<void>;
  secretRemove?: (name: string) => Promise<void>;
}

export interface SecretStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Shown in Settings. */
  where: string;
}

export function secretStore(): SecretStore {
  if (Capacitor.getPlatform() === 'android') {
    const p = registerPlugin<SecureKeysPlugin>('SecureKeys');
    return {
      get: async (n) => (await p.getAll()).values[n] ?? null,
      set: (n, v) => p.set({ name: n, value: v }),
      remove: (n) => p.remove({ name: n }),
      where: 'encrypted with the Android Keystore',
    };
  }
  const d = (typeof window !== 'undefined' ? (window as unknown as { distillerApp?: DesktopSecrets }).distillerApp : undefined) ?? {};
  if (d.secretGet && d.secretSet && d.secretRemove) {
    return {
      get: (n) => d.secretGet!(n),
      set: (n, v) => d.secretSet!(n, v),
      remove: (n) => d.secretRemove!(n),
      where: 'encrypted by Windows',
    };
  }
  return {
    get: async (n) => sessionStorage.getItem(n),
    set: async (n, v) => sessionStorage.setItem(n, v),
    remove: async (n) => sessionStorage.removeItem(n),
    where: 'for this browser tab only',
  };
}
