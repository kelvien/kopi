const dragSlop = 8;
const refreshDistance = 160;

export function bindPullToRefresh(page, onProgress, onRefresh) {
  const view = page.ownerDocument.defaultView;
  let pull;
  let refreshing = false;

  function reset() {
    if (!pull) return;
    pull = null;
    onProgress(0);
  }

  function start(event) {
    if (refreshing) return;
    reset();
    if (
      event.touches.length !== 1 ||
      view.scrollY > 0 ||
      event.target.closest('.phone-check-overlay, input, textarea, select, [contenteditable]')
    ) return;

    const { clientX, clientY } = event.touches[0];
    pull = { clientX, clientY, progress: 0 };
  }

  function move(event) {
    if (!pull) return;
    if (event.touches.length !== 1 || view.scrollY > 0 || !event.cancelable) {
      reset();
      return;
    }

    const { clientX, clientY } = event.touches[0];
    const dx = Math.abs(clientX - pull.clientX);
    const dy = clientY - pull.clientY;
    if (!pull.dragging) {
      if (Math.max(dx, Math.abs(dy)) < dragSlop) return;
      if (dy <= dx) {
        reset();
        return;
      }
      pull.dragging = true;
    }

    event.preventDefault();
    pull.progress = Math.max(0, Math.min(1, dy / refreshDistance));
    onProgress(pull.progress);
  }

  function end() {
    if (pull?.progress !== 1) {
      reset();
      return;
    }
    pull = null;
    refreshing = true;
    onRefresh();
  }

  page.addEventListener('touchstart', start, { passive: true });
  page.addEventListener('touchmove', move, { passive: false });
  page.addEventListener('touchend', end);
  page.addEventListener('touchcancel', reset);
  return () => {
    page.removeEventListener('touchstart', start);
    page.removeEventListener('touchmove', move);
    page.removeEventListener('touchend', end);
    page.removeEventListener('touchcancel', reset);
  };
}
