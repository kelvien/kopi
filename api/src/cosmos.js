import { CosmosClient } from '@azure/cosmos';
import { DefaultAzureCredential } from '@azure/identity';
import { getEmulatorOptions } from './cosmos-emulator.js';

export function connectCosmos(env = process.env, emulatorOptions = getEmulatorOptions(env)) {
  const required = emulatorOptions ? ['COSMOS_DATABASE'] : ['COSMOS_ENDPOINT', 'COSMOS_DATABASE'];
  for (const key of required) {
    if (!env[key]) throw new Error(`Missing ${key}`);
  }
  return new CosmosClient(emulatorOptions ?? {
    endpoint: env.COSMOS_ENDPOINT,
    aadCredentials: new DefaultAzureCredential(),
  }).database(env.COSMOS_DATABASE);
}

export function configuredContainer(database, setting, env = process.env) {
  if (!env[setting]) throw new Error(`Missing ${setting}`);
  if (setting === 'COSMOS_SETTINGS_CONTAINER' || setting === 'COSMOS_CUSTOMER_STATS_CONTAINER') {
    const containers = ['COSMOS_CONTAINER', 'COSMOS_MENU_CONTAINER', 'COSMOS_SETTINGS_CONTAINER', 'COSMOS_CUSTOMER_STATS_CONTAINER'];
    const conflict = containers.find((key) => key !== setting && env[key] === env[setting]);
    if (conflict) throw new Error(`${setting} must be distinct from ${conflict}.`);
  }
  return database.container(env[setting]);
}
