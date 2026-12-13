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

export async function fetchActiveOrders(phone, signal) {
  const { orders, customerOrder } = await request('/orders/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
    signal,
  });
  return { orders, customerOrder };
}

// Cancels the caller's own in-progress order; number is the order number on their queue row (or null).
export function cancelOrder(phone, number) {
  return request('/orders/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, number }),
  });
}

export async function saveCustomerOrderNote(phone, number, customerNote) {
  const { order } = await request('/orders/customer-note', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, number, customerNote }),
  });
  return order;
}

export function completeCustomerOrder(phone, number) {
  return request('/orders/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, number }),
  });
}

export function checkPhone(phone, signal) {
  return request('/check-phone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
    signal,
  });
}

// Returns { caffeinated, decaf }; either is null when that type isn't on today's menu.
export async function fetchCurrentBeans(signal) {
  const { beans } = await request('/beans', { signal });
  return beans;
}

export async function savePushSubscription(orderId, subscription) {
  await request(`/orders/${encodeURIComponent(orderId)}/push-subscription`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription),
  });
}

function adminHeaders(passcode, extra = {}) {
  return { 'X-Admin-Passcode': passcode, ...extra };
}

export async function fetchAdminOrders(passcode, signal) {
  const { orders } = await request('/manage/orders', { headers: adminHeaders(passcode), signal });
  return orders;
}

// from is the status the admin saw, so the change fails (409) if the order changed meanwhile.
export async function updateAdminOrderStatus(passcode, id, status, from) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: adminHeaders(passcode, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, from }),
  });
  return order;
}

export async function completeAdminOrder(passcode, id) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    headers: adminHeaders(passcode),
  });
  return order;
}

export async function updateAdminOrderNote(passcode, id, note) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/note`, {
    method: 'PUT',
    headers: adminHeaders(passcode, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ note }),
  });
  return order;
}

export async function updateAdminHalfCaffGrind(passcode, id, halfCaffGrindSize) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/half-caff-grind`, {
    method: 'PUT',
    headers: adminHeaders(passcode, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ halfCaffGrindSize }),
  });
  return order;
}

export async function updateAdminOrderGrind(passcode, id, grindSize) {
  return (await sendAdminJson(passcode, `/manage/orders/${encodeURIComponent(id)}/grind`, 'PUT', { grindSize })).order;
}

// photo is a JPEG Blob.
export async function uploadAdminOrderPhoto(passcode, id, photo) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}/photo`, {
    method: 'PUT',
    headers: adminHeaders(passcode, { 'Content-Type': 'image/jpeg' }),
    body: photo,
  });
  return order;
}

export const photoUrl = (photoId) => `${apiBaseUrl}/photos/${encodeURIComponent(photoId)}.jpg`;

export async function setAdminHalfCaffBlend(passcode, caffeinatedBeanId, decafBeanId, grindSize) {
  return (await sendAdminJson(passcode, '/manage/half-caff-blends', 'PUT', { caffeinatedBeanId, decafBeanId, grindSize })).blend;
}

export function fetchAdminMenu(passcode, signal) {
  return request('/manage/menu', { headers: adminHeaders(passcode), signal });
}

function sendAdminJson(passcode, path, method, body) {
  return request(path, {
    method,
    headers: adminHeaders(passcode, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
}

export async function createAdminBean(passcode, bean) {
  return (await sendAdminJson(passcode, '/manage/beans', 'POST', bean)).bean;
}

export async function updateAdminBean(passcode, id, bean) {
  return (await sendAdminJson(passcode, `/manage/beans/${encodeURIComponent(id)}`, 'PUT', bean)).bean;
}

// caffeine is 'caffeinated' or 'decaf'; a null beanId takes that type off the menu.
export async function setAdminCurrentBean(passcode, caffeine, beanId) {
  return (await sendAdminJson(passcode, '/manage/current-bean', 'PUT', { caffeine, beanId })).currentBeanIds;
}

export async function addAdminPhone(passcode, phone, name) {
  return (await sendAdminJson(passcode, '/manage/phones', 'POST', { phone, name })).phones;
}

export async function updateAdminPhone(passcode, phone, name) {
  const digits = phone.replace(/\D/g, '');
  return (await sendAdminJson(passcode, `/manage/phones/${digits}`, 'PUT', { name })).phones;
}

export async function removeAdminPhone(passcode, phone) {
  const digits = phone.replace(/\D/g, '');
  const { phones } = await request(`/manage/phones/${digits}`, { method: 'DELETE', headers: adminHeaders(passcode) });
  return phones;
}
