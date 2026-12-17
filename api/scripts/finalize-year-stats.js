import { isDeepStrictEqual } from 'node:util';
import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { customerStatsId, customerStatsType, ifMatch, readDocument } from '../src/customer-stats.js';
import { businessDate } from '../src/orders.js';
import { summarizeCustomerYear, summarizeShopYear } from '../src/year-stats.js';

const argument = process.argv[2];
const year = Number(argument);
if (process.argv.length !== 3 || !/^[1-9]\d{3}$/.test(argument ?? '')
  || year >= Number(businessDate().slice(0, 4))) {
  throw new Error('Usage: node scripts/finalize-year-stats.js <closed-year>');
}
const menu = configuredContainer(connectCosmos(), 'COSMOS_MENU_CONTAINER');
const shopId = `shop-stats:${year}`;
const priorShop = await readDocument(menu, shopId);
const customers = [];
const pages = menu.items.query({
  query: 'SELECT * FROM c WHERE c.type = @type AND c.year = @year',
  parameters: [{ name: '@type', value: customerStatsType }, { name: '@year', value: year }],
});
for await (const { resources } of pages.getAsyncIterator()) {
  for (const record of resources) {
    const previous = await readDocument(menu, customerStatsId(record.phone, year - 1));
    customers.push({
      id: record.id, etag: record._etag, previousSummary: record.summary,
      summary: summarizeCustomerYear(record, previous),
    });
  }
}

const shop = summarizeShopYear(customers.map(({ summary }) => summary));
const ranks = new Map(shop.ranking.map(({ cups, rank, percentile, topTenPercent }) =>
  [cups, { rank, percentile, topTenPercent }]));
for (const customer of customers) {
  const summary = { ...customer.summary, shopRanking: ranks.get(customer.summary.cups) ?? null };
  if (isDeepStrictEqual(customer.previousSummary, summary)) continue;
  const item = menu.item(customer.id, customer.id);
  const saved = await readDocument(menu, customer.id);
  if (saved?._etag !== customer.etag) {
    throw new Error('A customer projection changed during finalization. Wait for sync, then rerun.');
  }
  await item.replace({ ...saved, summary }, ifMatch(customer.etag));
}

const document = { id: shopId, type: 'shop-stats', year, ...shop };
if (priorShop) {
  if (Object.keys(document).some((key) => !isDeepStrictEqual(priorShop[key], document[key]))) {
    await menu.item(shopId, shopId).replace(document, ifMatch(priorShop._etag));
  }
} else {
  await menu.items.create(document);
}
console.log(`Finalized ${customers.length} customer summaries and shop stats for ${year}.`);
