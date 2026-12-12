using './main.bicep'

param namePrefix = 'kopi'
param staticWebAppLocation = 'eastus2'
// East US had no Cosmos DB capacity for new accounts.
param cosmosLocation = 'eastus2'
param additionalAllowedOrigins = ['https://kopi.kelvien.com']
// Read from the ADMIN_PASSCODES environment variable so passcodes never live in the repo.
param adminPasscodes = readEnvironmentVariable('ADMIN_PASSCODES', '')
