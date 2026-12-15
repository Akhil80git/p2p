import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

interface SwWindowClient {
  id: string;
  url: string;
  focused?: boolean;
  visibilityState?: DocumentVisibilityState;
  focus?: () => Promise<SwWindowClient>;
  postMessage: (message: unknown) => void;
}

interface SwRegistration {
  showNotification: (
    title: string,
    options?: NotificationOptions & {
      vibrate?: number[];
      renotify?: boolean;
      actions?: Array<{ action: string; title: string }>;
    }
  ) => Promise<void>;
  getNotifications?: (filter?: { tag?: string }) => Promise<Array<{ close: () => void }>>;
}

interface SwExtendableEvent extends Event {
  waitUntil: (f: Promise<unknown>) => void;
}

interface SwPushEvent extends SwExtendableEvent {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
}

interface SwNotificationEvent extends SwExtendableEvent {
  action: string;
  notification: Notification & { data?: Record<string, unknown> };
}

interface SwSyncEvent extends SwExtendableEvent {
  tag: string;
}

interface SwMessageEvent extends SwExtendableEvent {
  data?: { type?: string } | null;
}

interface SwGlobalScope {
  __WB_MANIFEST?: Array<{ url: string; revision: string | null } | string>;
  skipWaiting: () => Promise<void>;
  registration: SwRegistration;
  clients: {
    matchAll: (options?: {
      type?: 'window' | 'worker' | 'sharedworker' | 'all';
      includeUncontrolled?: boolean;
    }) => Promise<SwWindowClient[]>;
    openWindow?: (url: string) => Promise<SwWindowClient | null>;
  };
  addEventListener: {
    (type: 'push', listener: (event: SwPushEvent) => void): void;
    (type: 'notificationclick', listener: (event: SwNotificationEvent) => void): void;
    (type: 'sync' | 'periodicsync', listener: (event: SwSyncEvent) => void): void;
    (type: 'message', listener: (event: SwMessageEvent) => void): void;
  };
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision: string | null } | string>;
  }
}

const swSelf = self as unknown as SwGlobalScope;

const MAILBOX_DB = 'blinkqr_mailbox_v1';
const OUTBOX_STORE = 'outbox_items';
const DELIVERED_STORE = 'delivered_inbox';
const DEVICE_STATE_STORE = 'device_state';

interface AllowedNotifEntry {
  peerIds?: string[];
  usernames?: string[];
}

interface MailboxRow {
  id: string;
  toUsername?: string;
  fromUsername?: string;
  fromDisplayName?: string;
  fromPeerId?: string;
  kind?: string;
  text?: string;
  delivered?: boolean;
}

function openSwDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(MAILBOX_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          const outbox = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
          outbox.createIndex('by_recipient', 'toUsername', { unique: false });
          outbox.createIndex('by_sender', 'fromUsername', { unique: false });
        }
        if (!db.objectStoreNames.contains(DELIVERED_STORE)) {
          const delivered = db.createObjectStore(DELIVERED_STORE, { keyPath: 'id' });
          delivered.createIndex('by_owner', 'ownerUsername', { unique: false });
        }
        if (!db.objectStoreNames.contains('directory')) {
          db.createObjectStore('directory', { keyPath: 'username' });
        }
        if (!db.objectStoreNames.contains(DEVICE_STATE_STORE)) {
          db.createObjectStore(DEVICE_STATE_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function isSwPeerAllowed(
  allowedEntry: AllowedNotifEntry | null | undefined,
  peerId: string | null | undefined,
  username: string | null | undefined
): boolean {
  if (!allowedEntry || typeof allowedEntry !== 'object') return false;
  const peerIds = Array.isArray(allowedEntry.peerIds) ? allowedEntry.peerIds : [];
  const usernames = Array.isArray(allowedEntry.usernames) ? allowedEntry.usernames : [];
  if (peerId && peerIds.includes(peerId)) return true;
  const cleanUser = typeof username === 'string' ? username.trim().toLowerCase() : '';
  if (cleanUser && usernames.includes(cleanUser)) return true;
  if (typeof peerId === 'string' && peerId.startsWith('bqr-u-')) {
    const inferred = peerId.slice(6).toLowerCase();
    if (inferred && usernames.includes(inferred)) return true;
  }
  return false;
}

async function processPendingDeliveries(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const db = await openSwDb();
  if (!db) return;

  try {
    const { candidateUsernames, notificationsEnabled, allowedNotifPeers } = await new Promise<{
      candidateUsernames: string[];
      notificationsEnabled: boolean;
      allowedNotifPeers: AllowedNotifEntry | null;
    }>((resolve) => {
      try {
        const tx = db.transaction([DEVICE_STATE_STORE, 'directory'], 'readonly');
        const stateStore = tx.objectStore(DEVICE_STATE_STORE);
        const dirStore = tx.objectStore('directory');
        const activeReq = stateStore.get('activeUsername');
        const ownerReq = stateStore.get('lastOwnerUsername');
        const notifReq = stateStore.get('notificationsEnabled');
        const allowedReq = stateStore.get('allowedNotifPeers');
        const allDirReq = dirStore.getAll();

        let activeVal: string | null = null;
        let ownerVal: string | null = null;
        let notifVal: boolean | undefined;
        let allowedVal: AllowedNotifEntry | null = null;
        let dirRows: Array<{ username?: string; source?: string }> = [];

        activeReq.onsuccess = () => {
          const res = activeReq.result as { value?: string } | undefined;
          activeVal = res?.value || null;
        };
        ownerReq.onsuccess = () => {
          const res = ownerReq.result as { value?: string } | undefined;
          ownerVal = res?.value || null;
        };
        notifReq.onsuccess = () => {
          const res = notifReq.result as { value?: boolean } | undefined;
          notifVal = res ? res.value : undefined;
        };
        allowedReq.onsuccess = () => {
          const res = allowedReq.result as { value?: AllowedNotifEntry } | undefined;
          allowedVal = res?.value ?? null;
        };
        allDirReq.onsuccess = () => {
          dirRows = (allDirReq.result as Array<{ username?: string; source?: string }>) || [];
        };

        tx.oncomplete = () => {
          const validDirSet = new Set(
            dirRows.filter((u) => u?.username).map((u) => u.username as string)
          );
          const enabled = notifVal !== false;
          const primary = activeVal || ownerVal;
          if (primary && (validDirSet.size === 0 || validDirSet.has(primary))) {
            resolve({
              candidateUsernames: [primary],
              notificationsEnabled: enabled,
              allowedNotifPeers: allowedVal,
            });
            return;
          }
          const localOwners = dirRows
            .filter((u) => u?.username && u.source !== 'remote')
            .map((u) => u.username as string);
          resolve({
            candidateUsernames: localOwners,
            notificationsEnabled: enabled,
            allowedNotifPeers: allowedVal,
          });
        };
        tx.onerror = () =>
          resolve({
            candidateUsernames: [],
            notificationsEnabled: true,
            allowedNotifPeers: null,
          });
      } catch {
        resolve({
          candidateUsernames: [],
          notificationsEnabled: true,
          allowedNotifPeers: null,
        });
      }
    });

    if (!candidateUsernames.length) return;

    const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const hasFocusedClient = clients.some((client) => Boolean(client.focused));

    for (const targetUsername of candidateUsernames) {
      const pendingItems = await new Promise<MailboxRow[]>((resolve) => {
        try {
          const tx = db.transaction([OUTBOX_STORE, DELIVERED_STORE], 'readwrite');
          const outbox = tx.objectStore(OUTBOX_STORE);
          const delivered = tx.objectStore(DELIVERED_STORE);
          const idx = outbox.index('by_recipient');
          const req = idx.getAll(targetUsername);
          const moved: MailboxRow[] = [];
          req.onsuccess = () => {
            const rows = (req.result as MailboxRow[]) || [];
            for (const row of rows) {
              if (row && !row.delivered) {
                moved.push(row);
                delivered.put(Object.assign({}, row, { ownerUsername: targetUsername, delivered: true }));
                outbox.delete(row.id);
              }
            }
          };
          tx.oncomplete = () => resolve(moved);
          tx.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });

      if (!pendingItems.length) continue;

      for (const client of clients) {
        client.postMessage({
          type: 'MAILBOX_DELIVERED',
          username: targetUsername,
          count: pendingItems.length,
        });
      }

      const allowedItems = pendingItems.filter((row) =>
        isSwPeerAllowed(allowedNotifPeers, row.fromPeerId, row.fromUsername)
      );

      if (
        notificationsEnabled &&
        allowedItems.length > 0 &&
        !hasFocusedClient &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        const bySender = new Map<string, MailboxRow[]>();
        for (const row of allowedItems) {
          const senderKey = row.fromPeerId || row.fromUsername || targetUsername;
          const bucket = bySender.get(senderKey) || [];
          bucket.push(row);
          bySender.set(senderKey, bucket);
        }

        for (const [senderKey, list] of bySender.entries()) {
          const latest = list[list.length - 1];
          const senderLabel = latest.fromDisplayName || `@${latest.fromUsername || 'user'}`;
          const body =
            list.length > 1
              ? `${list.length} new messages & photos`
              : latest.kind === 'image'
                ? 'Sent you a photo'
                : latest.text || 'New message received';

          await swSelf.registration.showNotification(senderLabel, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: `blinkqr-chat-${senderKey}`,
            renotify: true,
            vibrate: [160, 70, 160],
            data: {
              url: latest.fromPeerId ? `/?openChat=${encodeURIComponent(latest.fromPeerId)}` : '/',
              peerId: latest.fromPeerId || null,
            },
          });
        }
      }
    }
  } finally {
    db.close();
  }
}

// ============================================================================
// Synchronous top-level event listeners (REQUIRED for waking closed PWAs)
// ============================================================================

swSelf.addEventListener('sync', (event) => {
  if (event.tag === 'blinkqr-deliver-mailbox') {
    event.waitUntil(processPendingDeliveries());
  }
});

swSelf.addEventListener('periodicsync', (event) => {
  if (event.tag === 'blinkqr-deliver-mailbox') {
    event.waitUntil(processPendingDeliveries());
  }
});

swSelf.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CHECK_MAILBOX') {
    event.waitUntil(processPendingDeliveries());
  }
});

swSelf.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data: Record<string, unknown> = {};
      if (event.data) {
        try {
          const parsed = event.data.json();
          if (parsed && typeof parsed === 'object') {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          data = { body: event.data.text() };
        }
      }

      const title = typeof data.title === 'string' && data.title ? data.title : 'P2PChat';
      const kind =
        data.kind === 'call-end'
          ? 'call-end'
          : data.kind === 'call'
            ? 'call'
            : data.kind === 'image'
              ? 'image'
              : 'text';
      const callId = typeof data.callId === 'string' && data.callId ? data.callId : null;
      const callMode = data.callMode === 'video' ? 'video' : 'audio';
      const body =
        typeof data.body === 'string' && data.body
          ? data.body
          : kind === 'call-end'
            ? callMode === 'video'
              ? 'Missed video call'
              : 'Missed audio call'
            : kind === 'call'
              ? callMode === 'video'
                ? 'Incoming HD video call'
                : 'Incoming HD audio call'
              : 'New message received';
      const peerId = typeof data.peerId === 'string' && data.peerId ? data.peerId : null;
      const fromUsername =
        typeof data.fromUsername === 'string' && data.fromUsername ? data.fromUsername : null;

      if (kind === 'call-end') {
        const callTag = callId ? `blinkqr-call-${callId}` : peerId ? `blinkqr-call-${peerId}` : 'blinkqr-call';
        if (typeof swSelf.registration.getNotifications === 'function') {
          try {
            const activeNotifs = await swSelf.registration.getNotifications({ tag: callTag });
            for (const n of activeNotifs) n.close();
          } catch {
            // Ignore getNotifications failure
          }
        }
        const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clients) {
          if (client.focused && client.visibilityState === 'visible') {
            return;
          }
        }
        await swSelf.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: callId ? `blinkqr-missed-${callId}` : 'blinkqr-missed-call',
          renotify: false,
          data: {
            url: peerId ? `/?openChat=${encodeURIComponent(peerId)}` : '/',
            peerId,
          },
        });
        return;
      }

      // If user is actively looking at the app right now, hand off in-app instead of showing a tray banner.
      const clients = await swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        if (client.focused && client.visibilityState === 'visible') {
          if (kind === 'call') {
            client.postMessage({ type: 'PUSH_CALL', peerId, callId, callMode });
          } else {
            client.postMessage({ type: 'PUSH_RECEIVED', peerId });
          }
          return;
        }
      }

      // When app is in background or completely closed, always satisfy userVisibleOnly: true
      // by calling registration.showNotification so the browser never revokes the subscription.
      if (kind === 'call') {
        const callUrl = `/?callPeer=${encodeURIComponent(peerId || '')}&callId=${encodeURIComponent(callId || '')}&callMode=${encodeURIComponent(callMode)}&callName=${encodeURIComponent(title)}&callAction=open`;
        await swSelf.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: callId ? `blinkqr-call-${callId}` : peerId ? `blinkqr-call-${peerId}` : 'blinkqr-call',
          renotify: true,
          requireInteraction: true,
          vibrate: [500, 200, 500, 200, 500, 200, 500, 200, 500],
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
          data: {
            kind: 'call',
            url: callUrl,
            peerId,
            fromUsername,
            callerName: title,
            callId,
            callMode,
          },
        });
        return;
      }

      await swSelf.registration.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: peerId ? `blinkqr-chat-${peerId}` : 'blinkqr-push',
        renotify: true,
        vibrate: [160, 70, 160],
        data: {
          url: peerId ? `/?openChat=${encodeURIComponent(peerId)}` : '/',
          peerId,
        },
      });
    })()
  );
});

swSelf.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const peerId = typeof data.peerId === 'string' && data.peerId ? data.peerId : null;
  const kind = data.kind === 'call' ? 'call' : 'chat';
  const callId = typeof data.callId === 'string' && data.callId ? data.callId : null;
  const callMode = data.callMode === 'video' ? 'video' : 'audio';
  const callerName = typeof data.callerName === 'string' ? data.callerName : '';
  const action = event.action || 'open';

  if (kind === 'call') {
    const targetCallUrl = `/?callPeer=${encodeURIComponent(peerId || '')}&callId=${encodeURIComponent(callId || '')}&callMode=${encodeURIComponent(callMode)}&callName=${encodeURIComponent(callerName)}&callAction=${encodeURIComponent(action === 'answer' ? 'answer' : action === 'decline' ? 'decline' : 'open')}`;

    event.waitUntil(
      swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({
            type: 'CALL_NOTIFICATION_ACTION',
            action: action === 'answer' ? 'answer' : action === 'decline' ? 'decline' : 'open',
            peerId,
            callId,
            callMode,
            callerName,
          });
          if (action !== 'decline' && client.focus) {
            return client.focus();
          }
          if (action === 'decline') {
            return undefined;
          }
        }
        if (action !== 'decline' && swSelf.clients.openWindow) {
          return swSelf.clients.openWindow(targetCallUrl);
        }
        return undefined;
      })
    );
    return;
  }

  const targetUrl =
    typeof data.url === 'string' && data.url
      ? data.url
      : peerId
        ? `/?openChat=${encodeURIComponent(peerId)}`
        : '/';

  event.waitUntil(
    swSelf.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.focus) {
          if (peerId) {
            client.postMessage({ type: 'OPEN_CHAT', peerId });
          }
          return client.focus();
        }
      }
      if (swSelf.clients.openWindow) {
        return swSelf.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

// ============================================================================
// Workbox Precaching & Runtime Caching
// ============================================================================

void swSelf.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

const wbManifest = self.__WB_MANIFEST || [];
precacheAndRoute(wbManifest);

if (wbManifest.length > 0) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('index.html'), {
      denylist: [/^\/api\//],
    })
  );
}

registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
  'GET'
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
  'GET'
);
