import { addRecord, updateRecord, deleteRecord, deleteAll, listRecords, exportRecords } from './storage/storage.js';
import { readPending, getDraft, captureDraft, editDraft, finishDraft, saveDocumentCopy } from './storage/pending.js';
import { access, authenticate, changePassword, config, defaults, entries, lock, setSession, setup } from './storage/vault.js';

import { openLedgerWindow } from './ledger-window.js';

let queue = Promise.resolve();
function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

const pages = ['popup/popup.html', 'history/history.html', 'review/editor.html'].map(path => chrome.runtime.getURL(path));
function isLedger(url) { return pages.includes((url || '').split(/[?#]/)[0]); }

async function badge() {
  const ready = await config();
  const count = Object.keys(await entries('drafts')).length;
  await chrome.action.setBadgeText({ text: ready ? (count ? String(count) : '') : '!' });
}
async function initialize() {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  await chrome.action.setBadgeBackgroundColor({ color: '#59F8E8' });
  await chrome.action.setBadgeTextColor({ color: '#000000' });
  await badge();
}
chrome.runtime.onInstalled.addListener(() => enqueue(async () => {
  await initialize();
  if (!await config()) await chrome.tabs.create({ url: pages[1] });
}));
chrome.runtime.onStartup.addListener(() => enqueue(initialize));
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'ledger-idle') enqueue(access);
});

chrome.action.onClicked.addListener(tab => enqueue(() =>
  openLedgerWindow(chrome, pages[0] + '#' + tab.id, { width: 470, height: 700 })));

async function closed(tabId) {
  const session = await access();
  if (!session?.views.includes(tabId)) return;
  const views = session.views.filter(id => id !== tabId);
  if (!views.length && !session.deadline) return lock();
  await chrome.storage.session.set({ ledgerAccess: { ...session, views } });
}
chrome.tabs.onRemoved.addListener(tabId => enqueue(async () => {
  await chrome.storage.session.remove('accountFlow:' + tabId);
  await closed(tabId);
}));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'complete' || change.url) enqueue(async () => {
    const session = await access();
    if (!session?.views.includes(tabId)) return;
    const contexts = await chrome.runtime.getContexts({ tabIds: [tabId] });
    if (!contexts.some(c => isLedger(c.documentUrl))) await closed(tabId);
  });
});

function tellSource(draft, type, extra = {}) {
  return chrome.tabs.sendMessage(draft.tabId, { type, form: draft.form, ...extra },
    { documentId: draft.documentId }).catch(() => false);
}
async function openReview(id) {
  if (!Object.hasOwn(await entries('drafts'), id)) throw Error('This draft is no longer available.');
  await chrome.windows.create({ type: 'popup', width: 450, height: 660,
    url: pages[2] + '#' + encodeURIComponent(id) });
}

// Short-lived handoff between two screens. Only a category survives navigation.
async function accountFlow(message, sender) {
  const key = 'accountFlow:' + sender.tab.id;
  const origin = new URL(sender.url).origin;
  const frames = (await chrome.storage.session.get(key))[key] || {};
  const frame = sender.frameId;
  const previous = frames[frame];
  let next;
  if (message.type === 'stageAccount') {
    if (!['Email address', 'Phone number'].includes(message.category) || !await config()) return;
    next = { category: message.category, origin, source: sender.documentId,
      token: crypto.randomUUID(), until: Date.now() + 5 * 60_000 };
  } else {
    if (!previous) return;
    if (message.type === 'clearAccount' && previous.token !== message.token) return;
    if (message.type === 'visitAccount' && previous.origin === origin && previous.until > Date.now() &&
        (!previous.destination || previous.destination === sender.documentId)) {
      next = previous;
      if (previous.source !== sender.documentId) next.destination = sender.documentId;
    }
  }
  if (next) frames[frame] = next;
  else delete frames[frame];
  if (Object.keys(frames).length) await chrome.storage.session.set({ [key]: frames });
  else await chrome.storage.session.remove(key);
  if (next) return { category: next.category, until: next.until, token: next.token };
}

async function dispatch(m, sender) {
  if (!isLedger(sender.url)) {
    if (!sender.tab || !sender.documentId || !/^https?:\/\//.test(sender.url) || !Number.isSafeInteger(m.form)) {
      throw Error('Unknown form.');
    }
    if (['stageAccount', 'visitAccount', 'clearAccount'].includes(m.type)) return accountFlow(m, sender);
    const id = sender.documentId + '/' + m.form;
    if (m.type === 'capture') {
      if (!await config()) throw Error('Set up your ledger password first.');
      const owner = { id, tabId: sender.tab.id, documentId: sender.documentId, form: m.form,
        domain: new URL(sender.url).hostname.replace(/^www\./, '') };
      const saved = await captureDraft(owner, m);
      if (m.first) await badge();
      return saved ? id : false;
    }
    if (m.type === 'openReview') return openReview(id);
    if (m.type === 'discard') {
      await finishDraft(id, false);
      return badge();
    }
    throw Error('Unknown form action.');
  }

  const vault = await config();
  const tabId = sender.tab?.id;
  if (!Number.isInteger(tabId)) throw Error('Open Privacy Ledger in its own window.');
  if (m.type === 'setup' || m.type === 'unlock') {
    const secret = m.type === 'setup' ? await setup(m.password) : await authenticate(m.password);
    const contexts = await chrome.runtime.getContexts({});
    const views = contexts.filter(c => c.tabId >= 0 && isLedger(c.documentUrl)).map(c => c.tabId);
    await setSession(secret, vault?.settings || defaults, [...new Set([...views, tabId])]);
    await badge();
    return;
  }
  const session = await access();
  if (m.type === 'state') {
    if (session && !session.views.includes(tabId)) {
      await chrome.storage.session.set({ ledgerAccess: { ...session, views: [...session.views, tabId] } });
    }
    return { configured: Boolean(vault), unlocked: Boolean(session), settings: vault?.settings || defaults };
  }
  if (!session) throw Error('Unlock Privacy Ledger to continue.');
  const settings = vault.settings;
  if (m.type === 'settings') {
    if (![0,1,5,15,30].includes(m.minutes) || typeof m.passwordToSave !== 'boolean') throw Error('Invalid lock settings.');
    if (settings.passwordToSave && !m.passwordToSave) await authenticate(m.password);
    const updated = { minutes: m.minutes, passwordToSave: m.passwordToSave, localAI: m.localAI === true };
    await chrome.storage.local.set({ vault: { ...vault, settings: updated } });
    await setSession(session.secret, updated, session.views);
    return;
  }
  if (m.type === 'lock') return lock();
  if (m.type === 'activity') {
    if (settings.minutes) await setSession(session.secret, settings, session.views);
    return;
  }
  if (settings.passwordToSave && (['confirm','addRecord','updateRecord'].includes(m.type) || (m.type === 'saveDocumentCopy' && m.kind === 'record'))) await authenticate(m.password);
  switch (m.type) {
    case 'changePassword': return changePassword(m.currentPassword, m.newPassword);
    case 'listRecords': return listRecords();
    case 'exportRecords': return exportRecords();
    case 'readPending': return readPending();
    case 'getDraft': return getDraft(m.id);
    case 'saveDocumentCopy': {
      if (m.expectedSavedAt && !settings.localAI) throw Error('Enable local AI in Settings first.');
      const copy = { ...m.copy };
      if (!settings.localAI) delete copy.takeaways;
      return saveDocumentCopy(m.kind, m.id, m.url, copy, m.expectedSavedAt);
    }
    case 'edit': return editDraft(m.id, m.key, m.edit);
    case 'confirm':
    case 'discard': {
      const draft = await getDraft(m.id);
      await finishDraft(m.id, m.type === 'confirm');
      await badge();
      if (draft) void tellSource(draft, 'finished');
      return;
    }
    case 'openReview': return openReview(m.id);
    case 'highlight': {
      const draft = await getDraft(m.id);
      if (!draft) return false;
      const found = await Promise.race([tellSource(draft, 'highlight', { key: m.key }),
        new Promise(resolve => setTimeout(() => resolve(false), 600))]);
      if (found) await chrome.tabs.update(draft.tabId, { active: true }).catch(() => {});
      return Boolean(found);
    }
    case 'addRecord': return addRecord(m.draft);
    case 'updateRecord': return updateRecord(m.id, m.draft);
    case 'deleteRecord': return deleteRecord(m.id);
    case 'deleteAll': return deleteAll();
    default: throw Error('Unknown action.');
  }
}
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  enqueue(() => dispatch(m, sender)).then(value => respond({ ok: true, value }),
    error => respond({ ok: false, error: error.message }));
  return true;
});
