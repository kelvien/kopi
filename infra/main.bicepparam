using './main.bicep'

param namePrefix = 'kopi'
param staticWebAppLocation = 'eastus2'
// East US had no Cosmos DB capacity for new accounts.
param cosmosLocation = 'eastus2'
param additionalAllowedOrigins = ['https://kopi.kelvien.com']
// Can read and write all Cosmos DB data, for editing the menu in Data Explorer.
// Comma-separated Entra object IDs from the COSMOS_DATA_EDITOR_PRINCIPAL_IDS environment variable.
param cosmosDataEditorPrincipalIds = filter(
  map(split(readEnvironmentVariable('COSMOS_DATA_EDITOR_PRINCIPAL_IDS', ''), ','), id => trim(id)),
  id => !empty(id)
)
// Read from the ADMIN_PASSCODES environment variable so passcodes never live in the repo.
param adminPasscodes = readEnvironmentVariable('ADMIN_PASSCODES', '')
// Order notification web push keys from the WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY environment variables.
param webPushPublicKey = readEnvironmentVariable('WEB_PUSH_PUBLIC_KEY', '')
param webPushPrivateKey = readEnvironmentVariable('WEB_PUSH_PRIVATE_KEY', '')
