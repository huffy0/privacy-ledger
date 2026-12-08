import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openLedgerWindow } from '../extension/ledger-window.js';

const base = 'chrome-extension://abc/popup/popup.html';
const size = { width: 470, height: 700 };

// A small stand-in for the chrome object. Windows live in a map.
function fakeChrome() {
  const registry = new Map();
  const calls = { create: 0, update: [], tabs: [] };
  let next = 1;
  const store = {};
  return {
    calls, registry,
    storage: { session: {
      get: async key => (key in store ? { [key]: store[key] } : {}),
      set: async value => Object.assign(store, value),
    } },
    windows: {
      create: async ({ url }) => {
        calls.create++;
        const win = { id: next++, state: 'normal', tabs: [{ id: 100 + next, url }] };
        registry.set(win.id, win);
        return win;
      },
      get: async id => { if (!registry.has(id)) throw Error('No window'); return registry.get(id); },
      update: async (id, info) => { calls.update.push([id, info]); },
    },
    tabs: { update: async (id, info) => { calls.tabs.push([id, info]); } },
  };
}

test('a second click focuses the open window instead of creating another', async () => {
  const api = fakeChrome();
  const first = await openLedgerWindow(api, base + '#5', size);
  const second = await openLedgerWindow(api, base + '#5', size);
  assert.equal(first, second);
  assert.equal(api.calls.create, 1);
  assert.deepEqual(api.calls.update.at(-1), [first, { focused: true }]);
  assert.equal(api.calls.tabs.length, 0, 'same tab, nothing to retarget');
});

test('clicking from another website tab points the same window at that tab', async () => {
  const api = fakeChrome();
  const id = await openLedgerWindow(api, base + '#5', size);
  await openLedgerWindow(api, base + '#9', size);
  assert.equal(api.calls.create, 1);
  assert.deepEqual(api.calls.tabs.at(-1)[1], { url: base + '#9' });
  assert.equal(api.registry.has(id), true);
});

test('a closed window is replaced and a minimized one is restored', async () => {
  const api = fakeChrome();
  const first = await openLedgerWindow(api, base + '#5', size);
  api.registry.delete(first);
  const second = await openLedgerWindow(api, base + '#5', size);
  assert.notEqual(first, second);
  assert.equal(api.calls.create, 2);
  api.registry.get(second).state = 'minimized';
  await openLedgerWindow(api, base + '#5', size);
  assert.deepEqual(api.calls.update.at(-1), [second, { focused: true, state: 'normal' }]);
  assert.equal(api.calls.create, 2);
});

test('a window that was navigated to another page is not reused', async () => {
  const api = fakeChrome();
  const first = await openLedgerWindow(api, base + '#5', size);
  api.registry.get(first).tabs[0].url = 'https://example.com/';
  await openLedgerWindow(api, base + '#5', size);
  assert.equal(api.calls.create, 2);
});
