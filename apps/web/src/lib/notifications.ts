/**
 * Real Browser & PWA Web Notifications Engine for Dollarino Wallet v3.0.0
 * Works across Desktop Chrome/Safari/Firefox/Edge and installed Mobile/Desktop PWAs.
 */

const PREF_KEY = 'dollarino_site_notifications_enabled';
const LOG_KEY = 'dollarino_site_notifications_log';

export type SiteNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface SiteNotificationRecord {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'success' | 'warn' | 'danger';
  createdAt: string;
  deliveredOs: boolean;
}

export function isWebNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getWebNotificationPermission(): SiteNotificationPermission {
  if (!isWebNotificationSupported()) return 'unsupported';
  return window.Notification.permission as SiteNotificationPermission;
}

export function isSiteNotificationsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw === null) return getWebNotificationPermission() === 'granted';
    return raw === '1';
  } catch {
    return false;
  }
}

export function setSiteNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
}

export function getSiteNotificationHistory(): SiteNotificationRecord[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

function appendHistory(rec: SiteNotificationRecord): void {
  try {
    const cur = getSiteNotificationHistory();
    localStorage.setItem(LOG_KEY, JSON.stringify([rec, ...cur].slice(0, 40)));
  } catch {
    // ignore
  }
}

export async function requestSiteNotificationPermission(): Promise<{
  permission: SiteNotificationPermission;
  enabled: boolean;
}> {
  if (!isWebNotificationSupported()) {
    return { permission: 'unsupported', enabled: false };
  }
  try {
    const perm = (await window.Notification.requestPermission()) as SiteNotificationPermission;
    const enabled = perm === 'granted';
    setSiteNotificationsEnabled(enabled);
    return { permission: perm, enabled };
  } catch {
    return { permission: getWebNotificationPermission(), enabled: false };
  }
}

/**
 * Fires a genuine Browser / OS / PWA Site Notification if enabled & permitted.
 * Prefers Service Worker `showNotification` (required on mobile PWA) and falls back to `new Notification(...)`.
 */
export async function sendSiteNotification(params: {
  title: string;
  body: string;
  level?: 'info' | 'success' | 'warn' | 'danger';
  tag?: string;
  force?: boolean;
}): Promise<{ deliveredOs: boolean; reason?: string }> {
  const level = params.level || 'info';
  const perm = getWebNotificationPermission();
  const enabled = params.force ? perm === 'granted' : isSiteNotificationsEnabled() && perm === 'granted';

  let deliveredOs = false;
  let reason: string | undefined;

  if (!isWebNotificationSupported()) {
    reason = 'unsupported';
  } else if (perm !== 'granted') {
    reason = perm;
  } else if (!enabled) {
    reason = 'disabled';
  } else {
    const options: NotificationOptions = {
      body: params.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      dir: 'rtl',
      lang: 'fa',
      tag: params.tag || `dollarino-${Date.now()}`,
      silent: false,
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(params.title, options);
          deliveredOs = true;
        }
      }
      if (!deliveredOs) {
        const n = new window.Notification(params.title, options);
        n.onclick = () => {
          try {
            window.focus();
            n.close();
          } catch {
            // ignore
          }
        };
        deliveredOs = true;
      }
    } catch {
      reason = 'dispatch_error';
    }
  }

  appendHistory({
    id: `sn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: params.title,
    body: params.body,
    level,
    createdAt: new Date().toISOString(),
    deliveredOs,
  });

  return { deliveredOs, reason };
}
