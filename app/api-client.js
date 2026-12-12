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

export function checkPhone(phone, signal) {
  return request('/check-phone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
    signal,
  });
}

export async function fetchCurrentBean(signal) {
  const { bean } = await request('/beans', { signal });
  return bean;
}

export async function fetchPushKey() {
  const { publicKey } = await request('/push-key');
  return publicKey;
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

export async function updateAdminOrderStatus(passcode, id, status) {
  const { order } = await request(`/manage/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: adminHeaders(passcode, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status }),
  });
  return order;
}
