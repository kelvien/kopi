import { saveOwnPushSubscription, savePushSubscription } from './api-client';

// Must match the API's WEB_PUSH_PUBLIC_KEY; without it, notifications aren't offered.
const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY?.trim();

// 'supported', 'denied', 'ios-home-screen' (iPhone/iPad Safari tab), 'ios-update' (Home Screen app on an
// iOS version without web push), or 'unsupported'.
export function orderNotificationSupport() {
  if (!publicKey || typeof window === 'undefined') return 'unsupported';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'denied' : 'supported';
  }
  // iOS only offers web push to sites opened from the Home Screen.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios) return 'unsupported';
  const standalone = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return standalone ? 'ios-update' : 'ios-home-screen';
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

// order is { id, phone } for an order placed in this browser, or { number, phone, passcode } for the customer's
// order found on the queue (e.g. placed in Safari before Kopi was opened from the iPhone Home Screen).
function saveSubscription(order, subscription) {
  if (order.id) return savePushSubscription(order.id, subscription.toJSON());
  return saveOwnPushSubscription(order.phone, order.passcode, order.number ?? null, subscription.toJSON());
}

// After a customer has turned notifications on in this browser, their later orders reuse that subscription
// without asking again. Returns false when there's nothing to reuse (or it belongs to another customer),
// so the button is shown instead.
export async function resubscribeOrder(order) {
  if (orderNotificationSupport() !== 'supported' || Notification.permission !== 'granted') return false;
  if (!order.phone || notificationOwner() !== order.phone) return false;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || !sameKey(subscription.options.applicationServerKey, base64UrlToBytes(publicKey))) return false;
  // Picks up a newer sw.js without waiting for the next page load.
  registration.update().catch(() => {});
  await saveSubscription(order, subscription);
  return true;
}

export async function enableOrderNotifications(order) {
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
  await saveSubscription(order, subscription);
  setNotificationOwner(order.phone);
}
