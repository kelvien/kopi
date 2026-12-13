export function getReceiptDurations(statusHistory, createdAt) {
  const history = Array.isArray(statusHistory) ? statusHistory : [];
  const readyIndex = history.findLastIndex((entry) => entry?.status === 'ready');
  if (readyIndex < 0) return { orderedToPreparing: null, preparingToReady: null, total: null };

  const preparingIndex = history.findLastIndex((entry, index) => index < readyIndex && entry?.status === 'preparing');
  const orderedIndex = preparingIndex < 0
    ? -1
    : history.findLastIndex((entry, index) => index < preparingIndex && entry?.status === 'received');
  const readyAt = Date.parse(history[readyIndex].at);
  const preparingAt = preparingIndex < 0 ? NaN : Date.parse(history[preparingIndex].at);
  const orderedAt = orderedIndex < 0 ? Date.parse(createdAt) : Date.parse(history[orderedIndex].at);
  const duration = (start, end) => Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;

  return {
    orderedToPreparing: duration(orderedAt, preparingAt),
    preparingToReady: duration(preparingAt, readyAt),
    total: duration(orderedAt, readyAt),
  };
}

export function formatDuration(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return null;
  const seconds = Math.floor(milliseconds / 1000);
  if (seconds === 0) return 'less than 1 second';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return [
    hours && `${hours} hr${hours === 1 ? '' : 's'}`,
    minutes && `${minutes} min`,
    remainingSeconds && `${remainingSeconds} sec`,
  ].filter(Boolean).join(' ');
}

export function formatOrderDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' }).format(date);
}
