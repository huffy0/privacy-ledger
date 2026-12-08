const KEY = 'ledgerWindow';
const sameDocument = (a, b) => String(a || '').split('#')[0] === String(b).split('#')[0];

// api is the chrome object (passed in so tests can use a fake).
export async function openLedgerWindow(api, url, size) {
  const stored = (await api.storage.session.get(KEY))[KEY];
  if (Number.isInteger(stored)) {
    const win = await api.windows.get(stored, { populate: true }).catch(() => null);
    const tab = win?.tabs?.length === 1 ? win.tabs[0] : null;
    if (tab && (!tab.url || sameDocument(tab.url, url))) {
      // The hash says which website tab the ledger is looking at.
      if (tab.url !== url) await api.tabs.update(tab.id, { url });
      await api.windows.update(win.id, win.state === 'minimized' ? { focused: true, state: 'normal' } : { focused: true });
      return win.id;
    }
  }
  const win = await api.windows.create({ type: 'popup', ...size, url });
  await api.storage.session.set({ [KEY]: win.id });
  return win.id;
}
