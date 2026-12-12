import { savePushSubscription } from './api-client';

// Must match the API's WEB_PUSH_PUBLIC_KEY; without it, notifications aren't offered.
const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY?.trim();

// 'supported', 'denied', 'ios-home-screen' (iPhone/iPad Safari tab), or 'unsupported'.
export function orderNotificationSupport() {
  if (!publicKey || typeof window === 'undefined') return 'unsupported';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'denied' : 'supported';
  }
  // iOS only offers web push to sites opened from the Home Screen.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? 'ios-home-screen' : 'unsupported';
}

// The phone that turned notifications on in this browser. Only that customer's later orders reuse the
// subscription, so another customer signing in here doesn't get it attached to their orders.
const ownerKey = 'kopi-notify-phone';

function notificationOwner() {
  try {
    return localStorage.getItem(ownerKey);
  } catch {
    return null;
  }
}

function setNotificationOwner(phone) {
  try {
    localStorage.setItem(ownerKey, phone);
  } catch {
    // Without storage, later orders show the button again instead of reusing the subscription.
  }
}

function base64UrlToBytes(value) {
  const base64 = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function sameKey(buffer, bytes) {
  if (!buffer) return false;
  const current = new Uint8Array(buffer);
  return current.length === bytes.length && current.every((byte, index) => byte === bytes[index]);
}

// After a customer has turned notifications on in this browser, their later orders reuse that subscription
// without asking again. Returns false when there's nothing to reuse (or it belongs to another customer),
// so the button is shown instead.
export async function resubscribeOrder(orderId, phone) {
  if (orderNotificationSupport() !== 'supported' || Notification.permission !== 'granted') return false;
  if (!phone || notificationOwner() !== phone) return false;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || !sameKey(subscription.options.applicationServerKey, base64UrlToBytes(publicKey))) return false;
  // Picks up a newer sw.js without waiting for the next page load.
  registration.update().catch(() => {});
  await savePushSubscription(orderId, subscription.toJSON());
  return true;
}

export async function enableOrderNotifications(orderId, phone) {
  // Ask first, while still handling the tap; Safari ignores permission requests made later.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    const error = new Error('Notifications are blocked. Allow them in your browser settings to be notified.');
    error.code = 'denied';
    throw error;
  }
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = base64UrlToBytes(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  await savePushSubscription(orderId, subscription.toJSON());
  setNotificationOwner(phone);
}
