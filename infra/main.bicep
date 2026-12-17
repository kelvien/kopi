targetScope = 'resourceGroup'

@description('Short lowercase prefix used for globally unique resource names.')
@minLength(2)
@maxLength(12)
param namePrefix string = 'kopi'

param location string = resourceGroup().location

@description('Static Web Apps supports fewer regions than Functions and Cosmos DB.')
param staticWebAppLocation string = 'eastus2'

@description('Cosmos DB region. Use another region when the resource group region lacks Cosmos capacity.')
param cosmosLocation string = location

@description('Additional browser origins, for example https://coffee.example.com. No trailing slash.')
param additionalAllowedOrigins array = []

@description('Comma-separated admin passcodes (promo codes), each at least 8 characters. Admins enter one with their phone number to sign in.')
@secure()
param adminPasscodes string = ''

@description('Web push VAPID public key (base64url). Leave empty to turn off order notifications.')
param webPushPublicKey string = ''

@description('Web push VAPID private key (base64url), paired with webPushPublicKey.')
@secure()
param webPushPrivateKey string = ''

@description('Microsoft Entra object IDs of people who edit Cosmos DB data in Data Explorer.')
param cosmosDataEditorPrincipalIds array = []

var suffix = uniqueString(resourceGroup().id)
var storageName = take(toLower('${namePrefix}${suffix}'), 24)
var databaseName = 'kopi'
var containerName = 'orders'
var menuContainerName = 'menu'
var settingsContainerName = 'settings'
var customerStatsContainerName = 'customer-stats'

resource website 'Microsoft.Web/staticSites@2023-12-01' = {
  name: '${namePrefix}-web-${suffix}'
  location: staticWebAppLocation
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Disabled'
  }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    supportsHttpsTrafficOnly: true
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

// Flex Consumption reads the deployed Functions package from this private container.
resource deploymentContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'function-deployments'
  properties: {
    publicAccess: 'None'
  }
}

// Photos of finished coffees, served by the API's photos function. They never expire.
resource photoContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'coffee-photos'
  properties: {
    publicAccess: 'None'
  }
}

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' = {
  name: '${namePrefix}-cosmos-${suffix}'
  location: cosmosLocation
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    capabilities: [
      { name: 'EnableServerless' }
    ]
    locations: [
      {
        locationName: cosmosLocation
        failoverPriority: 0
        isZoneRedundant: false
      }
    ]
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    disableLocalAuth: true
    minimalTlsVersion: 'Tls12'
    publicNetworkAccess: 'Enabled'
  }
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-05-15' = {
  parent: cosmos
  name: databaseName
  properties: {
    resource: {
      id: databaseName
    }
  }
}

resource orders 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: containerName
  properties: {
    resource: {
      id: containerName
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
        version: 2
      }
      // Orders never expire. -1 explicitly turns off the earlier 30-day TTL on deployed containers.
      defaultTtl: -1
    }
  }
}

// Catalog and current bean selection.
resource menu 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: menuContainerName
  properties: {
    resource: {
      id: menuContainerName
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
        version: 2
      }
    }
  }
}

// Shop settings, active-order locks, and the daily order counter.
resource settings 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: settingsContainerName
  properties: {
    resource: {
      id: settingsContainerName
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
        version: 2
      }
    }
  }
}

resource customerStats 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: customerStatsContainerName
  properties: {
    resource: {
      id: customerStatsContainerName
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
        version: 2
      }
    }
  }
}

resource leases 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = {
  parent: database
  name: 'leases'
  properties: {
    resource: {
      id: 'leases'
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
        version: 2
      }
    }
  }
}

// Flex Consumption: pay per use with a monthly free grant; replaces Linux Consumption (Y1).
resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${namePrefix}-plan-${suffix}'
  location: location
  kind: 'functionapp'
  sku: {
    name: 'FC1'
    tier: 'FlexConsumption'
  }
  properties: {
    reserved: true
  }
}

var storageConnection = 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'

resource functionApp 'Microsoft.Web/sites@2024-04-01' = {
  name: '${namePrefix}-api-${suffix}'
  location: location
  kind: 'functionapp,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${deploymentContainer.name}'
          // A connection string avoids role assignments, which the Contributor deploy identity can't create.
          authentication: {
            type: 'StorageAccountConnectionString'
            storageAccountConnectionStringName: 'DEPLOYMENT_STORAGE_CONNECTION_STRING'
          }
        }
      }
      scaleAndConcurrency: {
        maximumInstanceCount: 40
        instanceMemoryMB: 512
      }
      runtime: {
        name: 'node'
        version: '22'
      }
    }
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      cors: {
        allowedOrigins: concat(['https://${website.properties.defaultHostname}'], additionalAllowedOrigins)
        supportCredentials: false
      }
      appSettings: [
        { name: 'AzureWebJobsStorage', value: storageConnection }
        { name: 'DEPLOYMENT_STORAGE_CONNECTION_STRING', value: storageConnection }
        // Large enough for a resized coffee photo (photos.js maxPhotoBytes); other requests are small JSON.
        { name: 'FUNCTIONS_REQUEST_BODY_SIZE_LIMIT', value: '1048576' }
        { name: 'COSMOS_ENDPOINT', value: cosmos.properties.documentEndpoint }
        { name: 'COSMOS__accountEndpoint', value: cosmos.properties.documentEndpoint }
        { name: 'COSMOS_DATABASE', value: databaseName }
        { name: 'COSMOS_CONTAINER', value: containerName }
        { name: 'COSMOS_MENU_CONTAINER', value: menuContainerName }
        { name: 'COSMOS_SETTINGS_CONTAINER', value: settingsContainerName }
        { name: 'COSMOS_CUSTOMER_STATS_CONTAINER', value: customerStatsContainerName }
        { name: 'ADMIN_PASSCODES', value: adminPasscodes }
        { name: 'WEB_PUSH_PUBLIC_KEY', value: webPushPublicKey }
        { name: 'WEB_PUSH_PRIVATE_KEY', value: webPushPrivateKey }
        // Push services contact this address if notifications misbehave.
        { name: 'WEB_PUSH_SUBJECT', value: 'https://${website.properties.defaultHostname}' }
      ]
    }
  }
}

resource cosmosAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmos
  name: guid(cosmos.id, functionApp.id, 'orders-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${cosmos.id}/dbs/${databaseName}/colls/${containerName}'
  }
  dependsOn: [orders]
}

// The admin page edits the catalog through the Function.
resource menuAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmos
  name: guid(cosmos.id, functionApp.id, 'menu-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${cosmos.id}/dbs/${databaseName}/colls/${menuContainerName}'
  }
  dependsOn: [menu]
}

resource settingsAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmos
  name: guid(cosmos.id, functionApp.id, 'settings-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${cosmos.id}/dbs/${databaseName}/colls/${settings.name}'
  }
}

resource customerStatsAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmos
  name: guid(cosmos.id, functionApp.id, 'customer-stats-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${cosmos.id}/dbs/${databaseName}/colls/${customerStats.name}'
  }
}

resource leasesAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = {
  parent: cosmos
  name: guid(cosmos.id, functionApp.id, 'leases-contributor')
  properties: {
    principalId: functionApp.identity.principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: '${cosmos.id}/dbs/${databaseName}/colls/${leases.name}'
  }
}

// Data Explorer needs an account-wide data role; Azure portal roles don't grant data access.
resource dataEditorAccess 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-05-15' = [for principalId in cosmosDataEditorPrincipalIds: {
  parent: cosmos
  name: guid(cosmos.id, principalId, 'data-contributor')
  properties: {
    principalId: principalId
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
    scope: cosmos.id
  }
}]

output staticWebAppName string = website.name
output websiteUrl string = 'https://${website.properties.defaultHostname}'
output functionAppName string = functionApp.name
output apiBaseUrl string = 'https://${functionApp.properties.defaultHostName}/api'
output cosmosAccountName string = cosmos.name
output settingsContainerName string = settings.name
output customerStatsContainerName string = customerStats.name
