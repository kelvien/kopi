import { isDeepStrictEqual } from 'node:util';
import { customerStatsId, customerStatsType, ifMatch, readDocument } from './customer-stats.js';
import { businessDate } from './orders.js';
import { summarizeCustomerYear, summarizeShopYear } from './year-stats.js';

const throughMonthDay = '12-25';
const shopStatsType = 'shop-stats';
// December 26 at 12:05 a.m. in New York (EST), allowing time for the change feed.
export const yearStatsSchedule = '0 5 5 26 12 *';

export function latestRecapYear(now = new Date()) {
  const date = businessDate(now);
  const year = Number(date.slice(0, 4));
  return date.slice(5) > throughMonthDay ? year : year - 1;
}

export async function finalizeYearStats(stats, year, { skipCompleted = false } = {}) {
  const throughDate = `${year}-${throughMonthDay}`;
  const shopId = `${shopStatsType}:${year}`;
  const priorShop = await readDocument(stats, shopId);
  if (skipCompleted && priorShop?.throughDate === throughDate) return null;

  const customers = [];
  const pages = stats.items.query({
    query: 'SELECT * FROM c WHERE c.type = @type AND c.year = @year',
    parameters: [{ name: '@type', value: customerStatsType }, { name: '@year', value: year }],
  });
  for await (const { resources } of pages.getAsyncIterator()) {
    for (const record of resources) {
      const previous = await readDocument(stats, customerStatsId(record.phone, year - 1));
      customers.push({
        id: record.id, etag: record._etag, previousSummary: record.summary,
        summary: summarizeCustomerYear(record, previous, throughMonthDay),
      });
    }
  }

  const shop = summarizeShopYear(customers.map(({ summary }) => summary));
  const ranks = new Map(shop.ranking.map(({ cups, rank, percentile, topTenPercent }) =>
    [cups, { rank, percentile, topTenPercent }]));
  for (const customer of customers) {
    const summary = {
      ...customer.summary, throughDate, shopRanking: ranks.get(customer.summary.cups) ?? null,
    };
    if (isDeepStrictEqual(customer.previousSummary, summary)) continue;
    const saved = await readDocument(stats, customer.id);
    if (saved?._etag !== customer.etag) {
      throw new Error('A customer projection changed during finalization. Wait for sync, then rerun.');
    }
    await stats.item(customer.id, customer.id).replace({ ...saved, summary }, ifMatch(customer.etag));
  }

  const document = { id: shopId, type: shopStatsType, year, throughDate, ...shop };
  if (priorShop) {
    if (Object.keys(document).some((key) => !isDeepStrictEqual(priorShop[key], document[key]))) {
      await stats.item(shopId, shopId).replace(document, ifMatch(priorShop._etag));
    }
  } else {
    await stats.items.create(document);
  }
  return customers.length;
}
