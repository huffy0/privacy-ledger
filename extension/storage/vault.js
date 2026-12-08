import { createKeys, publicKey, privateKey, rewrapPrivateKey, verifyPassword, seal, unseal } from './crypto.js';

import { attachCopy } from '../shared/notice-data.js';

export const defaults = { minutes: 5, passwordToSave: false, localAI: false };
export async function config() { return (await chrome.storage.local.get('vault')).vault; }
export async function entries(name) { return (await chrome.storage.local.get(name))[name] || {}; }
export async function lock() {
  await chrome.storage.session.remove('ledgerAccess');
  await chrome.alarms.clear('ledger-idle');
}
export async function access() {
  const { ledgerAccess } = await chrome.storage.session.get('ledgerAccess');
  if (!ledgerAccess) return;
  // A worker restart between committing a password change and clearing the session must still lock the vault.
  if ((ledgerAccess.deadline && Date.now() >= ledgerAccess.deadline) || ledgerAccess.salt !== (await config())?.keys.salt) {
    await lock();
    return null;
  }
  return ledgerAccess;
}
export async function setSession(secret, settings, views) {
  const deadline = settings.minutes ? Date.now() + settings.minutes * 60000 : 0;
  const { keys } = await config();
  await chrome.storage.session.set({ ledgerAccess: { secret, deadline, views, salt: keys.salt } });
  if (deadline) await chrome.alarms.create('ledger-idle', { when: deadline });
  else await chrome.alarms.clear('ledger-idle');
}
export async function readKey() {
  const session = await access();
  if (!session) throw Error('Unlock Privacy Ledger to continue.');
  return privateKey((await config()).keys, session.secret);
}
export async function writeKey() {
  const vault = await config();
  if (!vault) throw Error('Open Privacy Ledger and create a password first.');
  return publicKey(vault.keys);
}
export async function authenticate(password) {
  if (typeof password !== 'string' || !password) throw Error('Enter your ledger password.');
  return verifyPassword((await config()).keys, password);
}
export async function changePassword(currentPassword, newPassword) {
  if (!await access()) throw Error('Unlock Privacy Ledger to continue.');
  if (typeof newPassword !== 'string' || !newPassword.trim()) throw Error('Choose a new ledger password.');
  const vault = await config();
  const keys = await rewrapPrivateKey(vault.keys, currentPassword, newPassword);
  await chrome.storage.local.set({ vault: { ...vault, keys } });
  await lock();
}
export function cleanEdits(fields, edits = {}) {
  const kept = {};
  for (const field of fields) {
    const edit = edits[field.key];
    if (!edit) continue;
    const patch = {};
    if (typeof edit.name === 'string') patch.name = edit.name;
    if (!field.checkbox && typeof edit.selected === 'boolean') patch.selected = edit.selected;
    if (Object.keys(patch).length) kept[field.key] = patch;
  }
  return kept;
}
export async function openDraft(key, id, entry) {
  const snapshot = await unseal(key, ['draft', id, entry.revision], entry.snapshot);
  const edits = entry.edits ? await unseal(key, ['edits', id], entry.edits) : {};
  if (entry.copies) {
    const copies = await unseal(key, ['copies', id], entry.copies);
    for (const [url, copy] of Object.entries(copies)) attachCopy(snapshot.evidence, url, copy);
  }
  return { ...snapshot, edits: cleanEdits(snapshot.fields, edits) };
}

// Commit the credential and both encrypted collections together. A failure leaves the old ledger intact.
export async function setup(password) {
  const old = await chrome.storage.local.get(['vault','records','drafts']);
  if (old.vault) throw Error('This ledger already has a password.');
  if (typeof password !== 'string' || !password.trim()) throw Error('Choose a ledger password.');
  const { keys, secret } = await createKeys(password);
  const writer = await publicKey(keys);
  const reader = await privateKey(keys, secret);
  async function verified(context, value) {
    const envelope = await seal(writer, context, value);
    await unseal(reader, context, envelope);
    return envelope;
  }
  const records = {}, drafts = {};
  for (const record of old.records || []) {
    if (!record.id || records[record.id]) throw Error('Cannot migrate a record with a missing or duplicate ID.');
    records[record.id] = await verified(['record', record.id], record);
  }
  for (const [id, oldDraft] of Object.entries(old.drafts || {})) {
    const { edits, ...snapshot } = oldDraft;
    snapshot.fields = snapshot.fields.map(field => field.checkbox
      ? { key: field.key, label: field.label, checkbox: true, toggled: field.toggled ?? null } : field);
    const revision = snapshot.revision;
    drafts[id] = { revision, snapshot: await verified(['draft', id, revision], snapshot) };
    const kept = cleanEdits(snapshot.fields, edits);
    if (Object.keys(kept).length) drafts[id].edits = await verified(['edits', id], kept);
  }
  await chrome.storage.local.set({ vault: { keys, settings: defaults }, drafts, records });
  return secret;
}
