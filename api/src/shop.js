export const shopStatusId = 'shop-status';
export const shopClosedMessage = 'Closed for now. Back brewing soon.';
const checkAgainSoon = 'Check again soon.';
export const shopTimeZone = 'America/New_York';

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const localClock = new Intl.DateTimeFormat('en-US', {
  timeZone: shopTimeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const reopeningClock = new Intl.DateTimeFormat('en-US', {
  timeZone: shopTimeZone, hour: 'numeric', minute: '2-digit', hour12: true,
});
const minuteMs = 60_000;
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

function shopLocalTime(now) {
  const parts = Object.fromEntries(localClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { day: weekdays.indexOf(parts.weekday), time: `${parts.hour}:${parts.minute}` };
}

function isWithinSchedule({ day, time }, schedule) {
  const { days, opensAt, closesAt } = schedule;
  if (opensAt < closesAt) return days.includes(day) && time >= opensAt && time < closesAt;
  // An overnight window belongs to the day it opens, even after midnight.
  return time >= opensAt ? days.includes(day) : time < closesAt && days.includes((day + 6) % 7);
}

function reopeningDetails(now, today, schedule) {
  let dayOffset = 0;
  let previousDay = today;
  const firstMinute = Math.floor(now.getTime() / minuteMs) + 1;
  // Eastern Time shifts at hour boundaries. Inspect each real hour so skipped
  // wall times aren't advertised and repeated hours are checked twice.
  for (let minute = firstMinute; minute < firstMinute + 8 * 24 * 60;) {
    const local = shopLocalTime(minute * minuteMs);
    if (local.day !== previousDay) dayOffset++;
    previousDay = local.day;
    const hour = local.time.slice(0, 2);
    const localMinute = Number(local.time.slice(3));
    const alreadyOpen = isWithinSchedule(local, schedule);
    const opensThisHour = schedule.days.includes(local.day)
      && schedule.opensAt.startsWith(`${hour}:`) && schedule.opensAt > local.time;
    if (alreadyOpen || opensThisHour) {
      const wait = alreadyOpen ? 0 : Number(schedule.opensAt.slice(3)) - localMinute;
      const when = dayOffset === 0 ? 'today' : dayOffset === 1 ? 'tomorrow' : `on ${weekdays[local.day]}`;
      const time = `${reopeningClock.format((minute + wait) * minuteMs)} Eastern Time`;
      return {
        message: `Check again ${when} at ${time}.`,
        reopeningTime: `${time} ${when}`,
      };
    }
    minute += 60 - localMinute;
  }
  return { message: checkAgainSoon };
}

export async function canPlaceOrder(repository, acceptsClosure, now = new Date()) {
  const { open, schedule } = await readShopSettings(repository);
  return open && (!schedule.enabled || acceptsClosure || isWithinSchedule(shopLocalTime(now), schedule));
}

export async function getShopStatus(repository, now = new Date()) {
  const { open, schedule } = await readShopSettings(repository);
  if (!open || !schedule.enabled) return { status: 200, jsonBody: { open } };

  const local = shopLocalTime(now);
  if (isWithinSchedule(local, schedule)) return { status: 200, jsonBody: { open: true } };
  return { status: 200, jsonBody: { open: false, ...reopeningDetails(now, local.day, schedule) } };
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
