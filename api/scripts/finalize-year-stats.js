import { configuredContainer, connectCosmos } from '../src/cosmos.js';
import { finalizeYearStats, latestRecapYear } from '../src/finalize-year-stats.js';

const argument = process.argv[2];
const year = Number(argument);
if (process.argv.length !== 3 || !/^[1-9]\d{3}$/.test(argument ?? '')) {
  throw new Error('Usage: node scripts/finalize-year-stats.js <year>');
}
if (year > latestRecapYear()) {
  throw new Error('A recap is available starting December 26 of that year in New York.');
}
const stats = configuredContainer(connectCosmos(), 'COSMOS_CUSTOMER_STATS_CONTAINER');
const customers = await finalizeYearStats(stats, year);
console.log(`Finalized ${customers} customer summaries and shop stats for ${year}.`);
