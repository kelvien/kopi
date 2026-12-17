import { businessDate } from './orders.js';
import { shopTimeZone } from './shop.js';

const msPerDay = 86_400_000;
const localHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: shopTimeZone, hour: '2-digit', hourCycle: 'h23',
});
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const seasonForMonth = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
  'summer', 'summer', 'fall', 'fall', 'fall', 'winter'];

function add(counts, value, count = 1) {
  counts.set(value, (counts.get(value) ?? 0) + count);
}

function ranked(counts) {
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA
    || (a < b ? -1 : a > b ? 1 : 0)).map(([value, count]) => ({ value, count }));
}

function calendarRun(values, step) {
  let longest = 0;
  let current = 0;
  let previous = -Infinity;
  for (const value of [...new Set(values)].sort((a, b) => a - b)) {
    current = value - previous === step ? current + 1 : 1;
    longest = Math.max(current, longest);
    previous = value;
  }
  return longest;
}

function summarize(orders, throughMonthDay) {
  const drinks = new Map();
  const caffeine = new Map();
  const creamers = new Map();
  const sweetness = new Map();
  const beans = new Map();
  const hours = new Map();
  const daysOfWeek = new Map();
  const months = new Map();
  const seasons = Object.fromEntries(['winter', 'spring', 'summer', 'fall'].map((season) =>
    [season, { cups: 0, drinks: new Map(), caffeine: new Map() }]));
  const days = new Set();
  let first = null;
  let last = null;
  let cups = 0;
  let cancellations = 0;
  let waitCount = 0;
  let totalWaitMs = 0;
  let fastestWaitMs = null;

  for (const order of Object.values(orders)) {
    if (order.outcome !== 'picked-up' && order.outcome !== 'cancelled') continue;
    const created = new Date(order.createdAt);
    const date = businessDate(created);
    if (throughMonthDay && date.slice(5) > throughMonthDay) continue;
    if (order.outcome === 'cancelled') {
      cancellations += 1;
      continue;
    }
    cups += 1;
    const day = Date.parse(`${date}T00:00:00Z`) / msPerDay;
    const month = Number(date.slice(5, 7));
    days.add(day);
    add(hours, Number(localHour.format(created)));
    add(daysOfWeek, new Date(day * msPerDay).getUTCDay());
    add(months, month);
    add(drinks, order.coffee);
    add(caffeine, order.caffeine);
    if (order.creamer) {
      add(creamers, order.creamer.flavor);
      add(sweetness, order.creamer.amount);
    }
    for (const bean of order.beans) add(beans, bean);

    const season = seasons[seasonForMonth[month - 1]];
    season.cups += 1;
    add(season.drinks, order.coffee);
    add(season.caffeine, order.caffeine);

    const earlier = first ? created - Date.parse(first.createdAt) : -1;
    const later = last ? created - Date.parse(last.createdAt) : 1;
    if (earlier < 0 || (earlier === 0 && order.coffee < first.coffee)) {
      first = { createdAt: order.createdAt, coffee: order.coffee };
    }
    if (later > 0 || (later === 0 && order.coffee < last.coffee)) {
      last = { createdAt: order.createdAt, coffee: order.coffee };
    }
    const wait = Date.parse(order.readyAt) - created;
    if (Number.isFinite(wait) && wait >= 0) {
      waitCount += 1;
      totalWaitMs += wait;
      fastestWaitMs = fastestWaitMs === null ? wait : Math.min(fastestWaitMs, wait);
    }
  }

  let previous = null;
  let longestGapDays = null;
  for (const day of [...days].sort((a, b) => a - b)) {
    if (previous !== null) longestGapDays = Math.max(longestGapDays ?? 0, day - previous);
    previous = day;
  }
  const popularDrinks = ranked(drinks);
  const usualWeekday = ranked(daysOfWeek)[0]?.value;
  return {
    cups,
    cancellations,
    signatureDrink: popularDrinks[0]?.value ?? null,
    drinks: popularDrinks,
    caffeineMix: ranked(caffeine),
    favoriteCreamerFlavor: ranked(creamers)[0]?.value ?? null,
    favoriteSweetness: ranked(sweetness)[0]?.value ?? null,
    usualHour: ranked(hours)[0]?.value ?? null,
    usualWeekday: weekdays[usualWeekday] ?? null,
    busiestMonth: ranked(months)[0]?.value ?? null,
    seasons: Object.fromEntries(Object.entries(seasons).map(([season, stats]) => [season, {
      cups: stats.cups, drinks: ranked(stats.drinks), caffeineMix: ranked(stats.caffeine),
    }])),
    longestDailyStreak: calendarRun(days, 1),
    longestWeeklyStreak: calendarRun([...days].map((day) => day - (((day + 3) % 7 + 7) % 7)), 7),
    longestGapDays,
    firstCoffee: first,
    lastCoffee: last,
    beansTried: [...beans.keys()].sort(),
    favoriteBean: ranked(beans)[0]?.value ?? null,
    averageWaitMs: waitCount ? totalWaitMs / waitCount : null,
    fastestWaitMs,
  };
}

export function summarizeCustomerYear(record, previousRecord, throughMonthDay) {
  const summary = summarize(record.orders, throughMonthDay);
  const previous = previousRecord?.year === record.year - 1
    ? summarize(previousRecord.orders, throughMonthDay)
    : null;
  return {
    ...summary,
    yearOverYear: previous ? {
      previousYear: previousRecord.year,
      previous,
      cupChange: summary.cups - previous.cups,
      cancellationChange: summary.cancellations - previous.cancellations,
    } : null,
  };
}

export function summarizeShopYear(customers) {
  const drinks = new Map();
  const cupCounts = new Map();
  let cups = 0;
  let cancellations = 0;
  let pickupCustomers = 0;
  let activeCustomers = 0;
  for (const customer of customers) {
    cups += customer.cups;
    cancellations += customer.cancellations;
    if (customer.cups || customer.cancellations) activeCustomers += 1;
    for (const { value, count } of customer.drinks) add(drinks, value, count);
    if (customer.cups === 0) continue;
    pickupCustomers += 1;
    add(cupCounts, customer.cups);
  }
  const topCutoff = Math.ceil(pickupCustomers * 0.1);
  let ahead = 0;
  const ranking = [...cupCounts].sort(([a], [b]) => b - a).map(([cupCount, customerCount]) => {
    const rank = ahead + 1;
    const percentile = (pickupCustomers - ahead) / pickupCustomers * 100;
    ahead += customerCount;
    return { cups: cupCount, customers: customerCount, rank, percentile, topTenPercent: rank <= topCutoff };
  });
  const popularDrinks = ranked(drinks);
  return {
    customers: activeCustomers,
    pickupCustomers,
    cups,
    cancellations,
    mostPopularDrink: popularDrinks[0]?.value ?? null,
    drinks: popularDrinks,
    ranking,
  };
}
