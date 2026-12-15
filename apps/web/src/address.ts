/** Whether the address says a pane is open (`?try`, `?scratch`). */
export function openInAddress(pane: string): boolean {
  return new URLSearchParams(window.location.search).has(pane);
}

/** The address saying whether a pane is open, the rest of it as it is. */
export function setOpenInAddress(pane: string, open: boolean): void {
  const query = new URLSearchParams(window.location.search);
  if (open) {
    query.set(pane, '');
  } else {
    query.delete(pane);
  }
  const search = query.toString().replace(/=(&|$)/g, '$1');
  window.history.replaceState(null, '', `${window.location.pathname}${search === '' ? '' : `?${search}`}`);
}
