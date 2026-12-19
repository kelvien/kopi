export const apiConfigured = Boolean(process.env.NEXT_PUBLIC_API_BASE_URL);
const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, '');

async function request(path, options = {}) {
  if (!apiConfigured) throw new Error('Ordering is not configured. Set NEXT_PUBLIC_API_BASE_URL when building the site.');
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const body = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : null;
    const error = new Error(body?.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

export function submitOrder(order) {
  return request('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(order),
  });
}

// passcode is the admin promo code from the phone cookie; admin numbers are rejected without it.
export async function fetchActiveOrders(phone, passcode, signal) {
  const { orders, customerOrder, cancelledOrder = null } = await request('/orders/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined }),
    signal,
  });
  // cancelledOrder is the customer's latest order when the shop recently cancelled it.
  return { orders, customerOrder, cancelledOrder };
}

// Cancels the caller's own in-progress order; number is the order number on their queue row (or null).
export function cancelOrder(phone, passcode, number) {
  return request('/orders/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined, number }),
  });
}

// Records that the customer dismissed the notice about the shop cancelling their order.
export function dismissCancelledOrder(phone, passcode, number) {
  return request('/orders/cancellation/dismiss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined, number }),
  });
}

export async function saveCustomerOrderNote(phone, passcode, number, customerNote) {
  const { order } = await request('/orders/customer-note', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined, number, customerNote }),
  });
  return order;
}

export function completeCustomerOrder(phone, passcode, number) {
  return request('/orders/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined, number }),
  });
}

export function checkPhone(phone, passcode, signal) {
  return request('/check-phone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined }),
    signal,
  });
}

// Returns current beans and saved blends between them.
export async function fetchCurrentBeans(signal) {
  const { beans, blends } = await request('/beans', { signal });
  return { ...beans, blends };
}

export async function fetchAvailableCreamers(signal) {
  return (await request('/flavors', { signal })).flavors;
}

export async function fetchShopStatus(signal) {
  const status = await request('/shop-status', { signal });
  if (typeof status?.open !== 'boolean') throw new Error('Invalid shop status response.');
  return status;
}

export async function createAdminCreamer(admin, flavor) {
  return (await sendAdminJson(admin, '/manage/flavors', 'POST', flavor)).flavor;
}

export async function updateAdminCreamer(admin, id, flavor) {
  return (await sendAdminJson(admin, `/manage/flavors/${encodeURIComponent(id)}`, 'PUT', flavor)).flavor;
}

export async function setAdminCreamerAvailability(admin, id, available) {
  return (await sendAdminJson(admin, `/manage/flavors/${encodeURIComponent(id)}/availability`, 'PUT', { available })).flavor;
}

export async function setAdminCreamerArchived(admin, id, archived) {
  return (await sendAdminJson(admin, `/manage/flavors/${encodeURIComponent(id)}/archive`, 'PUT', { archived })).flavor;
}

// Attaches a subscription to the caller's own in-progress order (number is its order number, or null).
export async function savePushSubscription(phone, passcode, number, subscription) {
  await request('/orders/push-subscription', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, passcode: passcode || undefined, number, subscription }),
  });
}

// admin is { phone, passcode } from the phone cookie.
function adminHeaders(admin, extra = {}) {
  return { 'X-Admin-Phone': admin.phone, 'X-Admin-Passcode': admin.passcode, ...extra };
}

export function manageAdminPush(admin, action, subscription) {
  return sendAdminJson(admin, '/manage/push-subscription', 'POST', { action, subscription });
}

export async function fetchAdminOrders(admin, signal) {
  const { orders } = await request('/manage/orders', { headers: adminHeaders(admin), signal });
  return orders;
}

export function fetchAdminGrindHistory(admin, id, signal) {
  return request(`/manage/orders/${encodeURIComponent(id)}/grind-history`, { headers: adminHeaders(admin), signal });
}

// from is the status the admin saw, so the change fails (409) if the order changed meanwhile.
export async function updateAdminOrderStatus(admin, id, status, from, { shotScore, shotResult, shotSeconds, preparedGrindSize, preparedGrinderId, reason } = {}) {
  const { order } = await sendAdminJson(admin, `/manage/orders/${encodeURIComponent(id)}`, 'PATCH', {
    status, from, shotScore, shotResult, shotSeconds, preparedGrindSize, preparedGrinderId, reason,
  });
  return order;
}

export async function updateAdminOrderDetails(admin, id, details) {
  return (await sendAdminJson(admin, `/manage/orders/${encodeURIComponent(id)}/details`, 'PUT', details)).order;
}

export async function completeAdminOrder(admin, id) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    headers: adminHeaders(admin),
  });
  return order;
}

export async function updateAdminOrderNote(admin, id, note) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/note`, {
    method: 'PUT',
    headers: adminHeaders(admin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ note }),
  });
  return order;
}

export async function updateAdminShotDetails(admin, id, { grindSize, shotScore, grinderId }) {
  return (await sendAdminJson(admin, `/manage/orders/${encodeURIComponent(id)}/shot-rating`, 'PUT', { grindSize, shotScore, grinderId })).order;
}

export async function updateAdminHalfCaffGrind(admin, id, halfCaffGrindSize, grinderId) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/half-caff-grind`, {
    method: 'PUT',
    headers: adminHeaders(admin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ halfCaffGrindSize, grinderId }),
  });
  return order;
}

export async function updateAdminOrderGrind(admin, id, grindSize, grinderId) {
  return (await sendAdminJson(admin, `/manage/orders/${encodeURIComponent(id)}/grind`, 'PUT', { grindSize, grinderId })).order;
}

// photo is a JPEG Blob.
export async function uploadAdminOrderPhoto(admin, id, photo) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/photo`, {
    method: 'PUT',
    headers: adminHeaders(admin, { 'Content-Type': 'image/jpeg' }),
    body: photo,
  });
  return order;
}

export const photoUrl = (photoId) => `${apiBaseUrl}/photos/${encodeURIComponent(photoId)}.jpg`;

export async function setAdminHalfCaffBlend(admin, caffeinatedBeanId, decafBeanId, initialGrindSize, grinderId) {
  return (await sendAdminJson(admin, '/manage/half-caff-blends', 'PUT', { caffeinatedBeanId, decafBeanId, initialGrindSize, grinderId })).blend;
}

export function setAdminHalfCaffBlendArchived(admin, caffeinatedBeanId, decafBeanId, archived) {
  return sendAdminJson(admin, `/manage/half-caff-blends/${encodeURIComponent(caffeinatedBeanId)}/${encodeURIComponent(decafBeanId)}/archive`, 'PUT', { archived });
}

export function fetchAdminMenu(admin, signal) {
  return request('/manage/menu', { headers: adminHeaders(admin), signal });
}

export function updateAdminShopSettings(admin, changes) {
  return sendAdminJson(admin, '/manage/shop-status', 'PUT', changes);
}

export function createAdminGrinder(admin, name) {
  return sendAdminJson(admin, '/manage/grinders', 'POST', { name });
}

export function selectAdminGrinder(admin, grinderId) {
  return sendAdminJson(admin, '/manage/grinders', 'PUT', { grinderId });
}

function sendAdminJson(admin, path, method, body) {
  return request(path, {
    method,
    headers: adminHeaders(admin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
}

export async function createAdminBean(admin, bean) {
  return (await sendAdminJson(admin, '/manage/beans', 'POST', bean)).bean;
}

export async function updateAdminBean(admin, id, bean) {
  return (await sendAdminJson(admin, `/manage/beans/${encodeURIComponent(id)}`, 'PUT', bean)).bean;
}

export function setAdminBeanArchived(admin, id, archived) {
  return sendAdminJson(admin, `/manage/beans/${encodeURIComponent(id)}/archive`, 'PUT', { archived });
}

// caffeine is 'caffeinated' or 'decaf'; selected adds or removes this bean from the menu.
export async function setAdminCurrentBean(admin, caffeine, beanId, selected) {
  return (await sendAdminJson(admin, '/manage/current-bean', 'PUT', { caffeine, beanId, selected })).currentBeanIds;
}

export async function addAdminPhone(admin, phone, name, isAdmin = false) {
  return (await sendAdminJson(admin, '/manage/phones', 'POST', { phone, name, isAdmin })).phones;
}

export async function updateAdminPhone(admin, phone, name, isAdmin) {
  const digits = phone.replace(/\D/g, '');
  return (await sendAdminJson(admin, `/manage/phones/${digits}`, 'PUT', { name, isAdmin })).phones;
}

export async function removeAdminPhone(admin, phone) {
  const digits = phone.replace(/\D/g, '');
  const { phones } = await request(`/manage/phones/${digits}`, { method: 'DELETE', headers: adminHeaders(admin) });
  return phones;
}
