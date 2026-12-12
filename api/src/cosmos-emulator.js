export function getEmulatorOptions(env) {
  const flag = env.KOPI_COSMOS_EMULATOR;
  if (flag === undefined || flag === 'false') return null;
  if (flag !== 'true') throw new Error('KOPI_COSMOS_EMULATOR must be true or false.');
  if (env.AZURE_FUNCTIONS_ENVIRONMENT !== 'Development' || env.WEBSITE_INSTANCE_ID) {
    throw new Error('KOPI_COSMOS_EMULATOR is only available in local Functions development.');
  }
  if (env.KOPI_LOCAL_TEST_DATA === 'true' || env.COSMOS_ENDPOINT) {
    throw new Error('Disable KOPI_LOCAL_TEST_DATA and clear COSMOS_ENDPOINT to use the emulator.');
  }

  return {
    endpoint: 'http://127.0.0.1:8081',
    connectionPolicy: { enableEndpointDiscovery: false },
  };
}
