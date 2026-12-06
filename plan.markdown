# Coffee Ordering App: Azure Functions + Cosmos DB Plan

## Goal

Host the customer-facing site on GitHub Pages, accept orders through an Azure
Function, and store them in Azure Cosmos DB. Keep all credentials out of the
public repository.

## Architecture

- **Static frontend:** GitHub Pages serves the menu and order form.
- **API:** An Azure Function receives and validates orders, calculates prices
  using the server-side menu, and writes orders to Cosmos DB.
- **Database:** Cosmos DB for NoSQL stores orders as documents.
- **Credentials:** The Function accesses Cosmos DB using a managed identity and
  Azure role-based access control where supported. No database key is included
  in frontend code or committed files.

## Implementation steps

1. **Prepare the frontend**
   - Keep the existing menu, size and quantity selection, and live total.
   - Change order submission to call the Function over HTTPS.
   - Show a clear success message only after the API confirms the order was
     saved; show an error if submission fails.

2. **Create Azure resources**
   - Create a Function App using a supported Node.js runtime and a hosting plan
     with a free monthly grant.
   - Create a Cosmos DB for NoSQL account with its free tier enabled, then add
     an `orders` database and container.
   - Configure the Function's managed identity and grant it only the Cosmos DB
     data permissions it needs.
   - Create and configure the Function App's required storage account. Check
     Azure pricing and set a budget alert because related resources or usage
     beyond free allowances may incur charges.

3. **Implement the order API**
   - Add `POST /api/orders` to validate customer name, menu item IDs, sizes, and
     quantities; calculate prices on the server; and save an order document.
   - Add `GET /api/orders` and `PATCH /api/orders/{id}` only if the barista
     dashboard is included.
   - Configure CORS for the GitHub Pages origin. CORS is a browser restriction,
     not authentication or abuse protection; validate every request on the
     server and consider rate limiting or other abuse controls.

4. **Protect staff operations**
   - Require staff authentication before exposing order lists or allowing status
     changes.
   - Do not put an admin key, database credential, or privileged API secret in
     the static site. If staff authentication is deferred, omit the dashboard
     endpoints rather than exposing them publicly.

5. **Deploy and verify**
   - Deploy the static frontend to GitHub Pages and the Function separately.
   - Configure the frontend with the Function's public HTTPS URL; this URL is
     not a secret.
   - Test valid and invalid orders, server-calculated totals, saved orders,
     failure messages, CORS behavior, and staff authorization if implemented.
   - Confirm Azure usage and billing alerts after deployment.

## Free-tier considerations

Azure Functions and Cosmos DB have free allowances, but they have separate
limits and eligibility requirements. The Function App also requires a storage
account. Review the current Azure pricing and limits for the selected region and
hosting options before deployment; do not assume the complete setup is
unconditionally free.
