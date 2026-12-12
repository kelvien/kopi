using './main.bicep'

param namePrefix = 'kopi'
param staticWebAppLocation = 'eastus2'
// East US had no Cosmos DB capacity for new accounts.
param cosmosLocation = 'eastus2'
param additionalAllowedOrigins = ['https://kopi.kelvien.com']
// Can read and write all Cosmos DB data, for editing the menu in Data Explorer.
param cosmosDataEditorPrincipalIds = ['c74150f9-c665-4347-9b94-5800e8b1b57c']
// Read from the ADMIN_PASSCODES environment variable so passcodes never live in the repo.
param adminPasscodes = readEnvironmentVariable('ADMIN_PASSCODES', '')
