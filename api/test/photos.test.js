import test from 'node:test';
import assert from 'node:assert/strict';
import { getPhoto, maxPhotoBytes, saveOrderPhoto } from '../src/photos.js';

const id = '01234567-89ab-4cde-8f01-23456789abcd';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function stores(order) {
  const documents = new Map(order ? [[order.id, { ...order }]] : []);
  const blobs = new Map();
  return {
    documents,
    blobs,
    orders: {
      read: async (orderId) => documents.get(orderId),
      async setPhoto(orderId, photo) {
        const existing = documents.get(orderId);
        if (!existing) return undefined;
        existing.photo = photo;
        return existing;
      },
    },
    photos: {
      put: async (name, bytes, metadata) => { blobs.set(name, { bytes, metadata }); },
      get: async (name) => blobs.get(name)?.bytes,
      delete: async (name) => { blobs.delete(name); },
    },
  };
}

test('saves a JPEG photo on the order without customer details, replacing the earlier one', async () => {
  const { documents, blobs, orders, photos } = stores({
    id, status: 'preparing', creamer: null, coffee: 'latte', caffeine: 2, customer: { name: 'Alex', phone: '+12345678900' },
  });
  const first = await saveOrderPhoto(id.toUpperCase(), 'image/jpeg', jpeg, orders, photos);
  assert.equal(first.status, 200);
  const firstId = first.jsonBody.order.photoId;
  assert.equal(documents.get(id).photo.id, firstId);
  assert.deepEqual([...blobs.keys()], [`${firstId}.jpg`]);
  const { metadata } = blobs.get(`${firstId}.jpg`);
  assert.equal(metadata.coffee, 'latte');
  assert.ok(!JSON.stringify(metadata).includes('Alex') && !JSON.stringify(metadata).includes('+1234'));

  const second = await saveOrderPhoto(id, 'image/jpeg', jpeg, orders, photos);
  assert.notEqual(second.jsonBody.order.photoId, firstId);
  assert.deepEqual([...blobs.keys()], [`${second.jsonBody.order.photoId}.jpg`]);
});

test('rejects photos that are not JPEGs, too large, or for unknown orders', async () => {
  const { blobs, orders, photos } = stores({ id, status: 'preparing', creamer: null });
  assert.equal((await saveOrderPhoto(id, 'image/png', jpeg, orders, photos)).status, 415);
  assert.equal((await saveOrderPhoto(id, 'image/jpeg', Buffer.from('not a jpeg'), orders, photos)).status, 400);
  const large = Buffer.concat([jpeg, Buffer.alloc(maxPhotoBytes)]);
  assert.equal((await saveOrderPhoto(id, 'image/jpeg', large, orders, photos)).status, 413);
  assert.equal((await saveOrderPhoto('bad', 'image/jpeg', jpeg, orders, photos)).status, 404);
  assert.equal((await saveOrderPhoto(id.replace('0123', '9999'), 'image/jpeg', jpeg, orders, photos)).status, 404);
  assert.equal(blobs.size, 0);
});

test('adds and replaces past-order photos without changing status or its history', async () => {
  for (const status of ['picked-up', 'cancelled']) {
    const original = {
      id, status, creamer: null, caffeine: 0,
      updatedAt: '2026-12-11T00:00:00.000Z',
      statusHistory: [{ status, at: '2026-12-11T00:00:00.000Z' }],
    };
    const { documents, orders, photos } = stores(structuredClone(original));
    for (let upload = 0; upload < 2; upload += 1) {
      const result = await saveOrderPhoto(id, 'image/jpeg', jpeg, orders, photos);
      assert.equal(result.status, 200);
      assert.ok(result.jsonBody.order.photoId);
      const { photo, ...unchanged } = documents.get(id);
      assert.ok(photo.id);
      assert.deepEqual(unchanged, original);
    }
  }
});

test('serves saved photos by their unguessable name only', async () => {
  const { orders, photos } = stores({ id, status: 'preparing', creamer: null });
  const { photoId } = (await saveOrderPhoto(id, 'image/jpeg', jpeg, orders, photos)).jsonBody.order;
  const found = await getPhoto(`${photoId}.jpg`, photos);
  assert.equal(found.status, 200);
  assert.equal(found.headers['Content-Type'], 'image/jpeg');
  assert.deepEqual(found.body, jpeg);
  assert.equal((await getPhoto(`${id}.jpg`, photos)).status, 404);
  assert.equal((await getPhoto('../secret.jpg', photos)).status, 404);
  assert.equal((await getPhoto(photoId, photos)).status, 404);
});
