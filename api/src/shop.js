export const shopStatusId = 'shop-status';
export const shopClosedMessage = 'The espresso machine has signed off for the day. Try again tomorrow.';

export async function isShopOpen(repository) {
  const status = await repository.read(shopStatusId);
  return status?.open !== false;
}

export async function getShopStatus(repository) {
  return { status: 200, jsonBody: { open: await isShopOpen(repository) } };
}

export async function setShopOpen(body, repository) {
  if (typeof body?.open !== 'boolean') {
    return { status: 400, jsonBody: { error: 'Shop availability must be true or false.' } };
  }
  const existing = await repository.read(shopStatusId);
  try {
    if (existing) await repository.replace({ ...existing, open: body.open }, existing._etag);
    else await repository.create({ id: shopStatusId, open: body.open });
  } catch (error) {
    if (error.code === 409 || error.code === 412) {
      return { status: 409, jsonBody: { error: 'Shop availability changed while saving. Refresh and try again.' } };
    }
    throw error;
  }
  return { status: 200, jsonBody: { open: body.open } };
}
