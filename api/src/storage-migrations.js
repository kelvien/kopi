import { isDeepStrictEqual } from 'node:util';
import { allowedPhonesId } from './allowed-phones.js';
import { customerStatsType, shopStatsType } from './customer-stats.js';
import { grinderSettingsId } from './grinders.js';
import { orderLockPrefix } from './orders.js';
import { adminPushType } from './push.js';
import { shopStatusId } from './shop.js';

const settingsQuery = {
  query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.id) OR c.type = @pushType',
  parameters: [
    { name: '@ids', value: [allowedPhonesId, grinderSettingsId, shopStatusId] },
    { name: '@pushType', value: adminPushType },
  ],
};
const statsQuery = {
  query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@types, c.type)',
  parameters: [{ name: '@types', value: [customerStatsType, shopStatsType] }],
};
const lockQuery = {
  query: 'SELECT * FROM c WHERE STARTSWITH(c.id, @prefix)',
  parameters: [{ name: '@prefix', value: orderLockPrefix }],
};

async function snapshot(container, query) {
  const { resources } = await container.items.query(query).fetchAll();
  return new Map(resources.map(({ _rid, _self, _etag, _attachments, _ts, ...document }) => [document.id, document]));
}

export class StorageMigrationConflict extends Error {}

async function copyDocuments(from, to, { sourceQuery, destinationQuery = 'SELECT * FROM c', label }) {
  if (from.id === to.id) throw new StorageMigrationConflict('Source and destination must be distinct.');
  const source = await snapshot(from, sourceQuery);
  const destination = await snapshot(to, destinationQuery);
  for (const [id, existing] of destination) {
    if (!isDeepStrictEqual(existing, source.get(id))) {
      throw new StorageMigrationConflict(`Destination contains ${label} that differ from the source; nothing was overwritten.`);
    }
  }
  // Create only: a concurrent write must fail rather than be overwritten.
  for (const [id, document] of source) {
    if (!destination.has(id)) await to.items.create(document);
  }
  const verified = await snapshot(to, destinationQuery);
  if (!isDeepStrictEqual(verified, source) || !isDeepStrictEqual(await snapshot(from, sourceQuery), source)) {
    throw new StorageMigrationConflict(`The ${label} changed during migration or verification failed; do not deploy yet.`);
  }
  return source.size;
}

export function migrateSettings(menu, settings) {
  return copyDocuments(menu, settings, { sourceQuery: settingsQuery, label: 'settings' });
}

export async function migrateOperationalData(menu, settings, stats) {
  if (new Set([menu.id, settings.id, stats.id]).size !== 3) {
    throw new StorageMigrationConflict('Menu, settings, and customer stats must be distinct containers.');
  }
  const statsCount = await copyDocuments(menu, stats, { sourceQuery: statsQuery, label: 'stats documents' });
  const lockCount = await copyDocuments(menu, settings, {
    sourceQuery: lockQuery, destinationQuery: lockQuery, label: 'order locks',
  });
  return { statsCount, lockCount };
}
