// Phone / desktop notifications. The Android app's WebView has no web Notification API,
// so on Android they go through the app's native AppNotify bridge (MainActivity).
import { Capacitor, registerPlugin } from '@capacitor/core';

export type OsNotifyPermission = NotificationPermission | 'unsupported';

interface AppNotifyPlugin {
  status(): Promise<{ permission: NotificationPermission }>;
  request(): Promise<{ permission: NotificationPermission }>;
  show(opts: { title: string; body: string }): Promise<void>;
}

const native = Capacitor.isNativePlatform() ? registerPlugin<AppNotifyPlugin>('AppNotify') : null;
const hasWeb = () => typeof window !== 'undefined' && 'Notification' in window;

/** Best guess before the async check finishes. */
export function initialNotifyPermission(): OsNotifyPermission {
  if (native) return 'default';
  return hasWeb() ? Notification.permission : 'unsupported';
}

export async function notifyPermission(): Promise<OsNotifyPermission> {
  if (native) {
    try {
      return (await native.status()).permission;
    } catch {
      return 'unsupported';
    }
  }
  return hasWeb() ? Notification.permission : 'unsupported';
}

export async function requestNotifyPermission(): Promise<OsNotifyPermission> {
  if (native) {
    try {
      return (await native.request()).permission;
    } catch {
      return notifyPermission();
    }
  }
  if (!hasWeb()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** Shows a system notification; quietly does nothing if notifications are off. */
export function showOsNotification(title: string, body: string): void {
  if (native) {
    native.show({ title, body }).catch(() => undefined);
    return;
  }
  if (!hasWeb() || Notification.permission !== 'granted') return;
  try {
    // Windows app and desktop browsers: a plain notification (shows as a Windows toast).
    new Notification(title, { body, icon: '/pwa-192x192.png' });
  } catch {
    // Some mobile browsers only allow notifications through the service worker.
    navigator.serviceWorker?.getRegistration()
      .then((reg) => reg?.showNotification(title, { body, icon: '/pwa-192x192.png', tag: `fd-alert-${Date.now()}` }))
      .catch(() => undefined);
  }
}
