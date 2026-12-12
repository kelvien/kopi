import { randomUUID } from 'node:crypto';
import { adminOrder } from './admin.js';

// Blob container for coffee photos. Unlike orders, photos never expire.
export const photoContainer = 'coffee-photos';
// The admin page resizes photos to well under this; keep it below FUNCTIONS_REQUEST_BODY_SIZE_LIMIT.
export const maxPhotoBytes = 1_000_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const photoName = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.jpg$/;

const isJpeg = (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

// Saves a JPEG photo of the prepared coffee and links it to the order, replacing any earlier photo.
export async function saveOrderPhoto(id, contentType, bytes, orders, photos) {
  if (typeof id !== 'string' || !uuid.test(id)) {
    return { status: 404, jsonBody: { error: 'Order not found.' } };
  }
  if (!contentType?.toLowerCase().startsWith('image/jpeg')) {
    return { status: 415, jsonBody: { error: 'The photo must be a JPEG image.' } };
  }
  if (bytes.length > maxPhotoBytes) {
    return { status: 413, jsonBody: { error: 'The photo is too large.' } };
  }
  if (!isJpeg(bytes)) {
    return { status: 400, jsonBody: { error: 'The photo must be a JPEG image.' } };
  }
  const existing = await orders.read(id.toLowerCase());
  if (!existing) return { status: 404, jsonBody: { error: 'Order not found.' } };

  const previousId = existing.photo?.id;
  const photo = { id: randomUUID(), takenAt: new Date().toISOString() };
  // Photos outlive orders, so keep the coffee but not the customer's details.
  await photos.put(`${photo.id}.jpg`, bytes, {
    coffee: String(existing.coffee),
    caffeine: String(existing.caffeine),
    takenAt: photo.takenAt,
  });
  const order = await orders.setPhoto(existing.id, photo);
  if (!order) return { status: 404, jsonBody: { error: 'Order not found.' } };
  if (typeof previousId === 'string' && uuid.test(previousId)) {
    try {
      await photos.delete(`${previousId}.jpg`);
    } catch {
      // A leftover replaced photo is harmless.
    }
  }
  return { status: 200, jsonBody: { order: adminOrder(order) } };
}

// Photo URLs are unguessable, so they can be shown in notifications without signing in.
export async function getPhoto(name, photos) {
  const match = typeof name === 'string' && photoName.exec(name);
  const bytes = match && await photos.get(name);
  if (!bytes) return { status: 404, jsonBody: { error: 'Photo not found.' } };
  return {
    status: 200,
    body: bytes,
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' },
  };
}
