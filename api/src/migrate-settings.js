import { isDeepStrictEqual } from 'node:util';
import { allowedPhonesId } from './allowed-phones.js';
import { grinderSettingsId } from './grinders.js';
import { adminPushType } from './push.js';
import { shopStatusId } from './shop.js';

const sourceQuery = {
  query: 'SELECT * FROM c WHERE ARRAY_CONTAINS(@ids, c.id) OR c.type = @pushType',
  parameters: [
    { name: '@ids', value: [allowedPhonesId, grinderSettingsId, shopStatusId] },
    { name: '@pushType', value: adminPushType },
  ],
};

async function snapshot(container, query) {
  const { resources } = await container.items.query(query).fetchAll();
  return new Map(resources.map(({ _rid, _self, _etag, _attachments, _ts, ...document }) => [document.id, document]));
}

export class SettingsMigrationConflict extends Error {}

export async function migrateSettings(menu, settings) {
  if (menu.id === settings.id) throw new SettingsMigrationConflict('Source and destination must be distinct.');
  const source = await snapshot(menu, sourceQuery);
  const destination = await snapshot(settings, 'SELECT * FROM c');
  for (const [id, existing] of destination) {
    if (!isDeepStrictEqual(existing, source.get(id))) {
      throw new SettingsMigrationConflict('Destination contains settings that differ from the source; nothing was overwritten.');
    }
  }
  // Create only: a concurrent write must fail rather than be overwritten.
  for (const [id, document] of source) {
    if (!destination.has(id)) await settings.items.create(document);
  }
  const verified = await snapshot(settings, 'SELECT * FROM c');
  if (!isDeepStrictEqual(verified, source) || !isDeepStrictEqual(await snapshot(menu, sourceQuery), source)) {
    throw new SettingsMigrationConflict('Settings changed during migration or verification failed; do not deploy yet.');
  }
  return source.size;
}
