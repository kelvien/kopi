export const shopStatusId = 'shop-status';
export const shopClosedMessage = 'Closed for now. The beans can wait.';
export const shopTimeZone = 'America/New_York';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const localClock = new Intl.DateTimeFormat('en-US', {
  timeZone: shopTimeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const defaultSchedule = {
  enabled: false, days: [0, 1, 2, 3, 4, 5, 6], opensAt: '09:00', closesAt: '17:00',
};
const localTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const settingsFrom = (document) => ({
  open: document?.open !== false,
  schedule: document?.schedule ?? defaultSchedule,
  timeZone: shopTimeZone,
});

export async function readShopSettings(repository) {
  return settingsFrom(await repository.read(shopStatusId));
}

export async function isShopOpen(repository, now = new Date()) {
  const { open, schedule } = await readShopSettings(repository);
  if (!open || !schedule.enabled) return open;

  const parts = Object.fromEntries(localClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = weekdays.indexOf(parts.weekday);
  const time = `${parts.hour}:${parts.minute}`;
  const { days, opensAt, closesAt } = schedule;
  if (opensAt < closesAt) return days.includes(today) && time >= opensAt && time < closesAt;
  // An overnight window belongs to the day it opens, even after midnight.
  return time >= opensAt ? days.includes(today) : time < closesAt && days.includes((today + 6) % 7);
}

export async function getShopStatus(repository, now) {
  return { status: 200, jsonBody: { open: await isShopOpen(repository, now) } };
}

export async function updateShopSettings(body, repository) {
  const { open, schedule } = body ?? {};
  const invalid = (error) => ({ status: 400, jsonBody: { error } });
  if (open === undefined && schedule === undefined) return invalid('Provide shop availability or a schedule.');
  if (open !== undefined && typeof open !== 'boolean') return invalid('Shop availability must be true or false.');
  if (schedule !== undefined) {
    if (typeof schedule?.enabled !== 'boolean') return invalid('Scheduled hours must be on or off.');
    const { opensAt, closesAt, days } = schedule;
    if ([opensAt, closesAt].some((time) => typeof time !== 'string' || !localTime.test(time)) || opensAt === closesAt) {
      return invalid('Choose different opening and closing times.');
    }
    if (!Array.isArray(days) || days.length === 0 || days.length > 7 || new Set(days).size !== days.length
      || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
      return invalid('Choose at least one valid opening day without duplicates.');
    }
  }
  const existing = await repository.read(shopStatusId);
  const current = settingsFrom(existing);
  const next = {
    id: shopStatusId,
    open: open ?? current.open,
    schedule: schedule === undefined ? current.schedule : {
      enabled: schedule.enabled, days: schedule.days, opensAt: schedule.opensAt, closesAt: schedule.closesAt,
    },
  };
  try {
    if (existing) await repository.replace(next, existing._etag);
    else await repository.create(next);
  } catch (error) {
    if (error.code === 409 || error.code === 412) {
      return { status: 409, jsonBody: { error: 'Shop availability changed while saving. Refresh and try again.' } };
    }
    throw error;
  }
  return { status: 200, jsonBody: settingsFrom(next) };
}
