import { cleanLabel, looksLikeValue, LIMITS } from './validate.js';

import { entries, openDraft, readKey, writeKey } from './vault.js';
import { seal } from './crypto.js';
import { appendRecord, newRecord } from './storage.js';

export async function readPending() {
  const reader = await readKey();
  const rows = await Promise.all(Object.entries(await entries('drafts')).map(async ([id, entry]) =>
    [id, await openDraft(reader, id, entry)]));
  return Object.fromEntries(rows);
}

export async function getDraft(id) {
  const entry = (await entries('drafts'))[id];
  return entry ? openDraft(await readKey(), id, entry) : null;
}

function validLabel(label) {
  return typeof label === 'string' && label.trim() && label.length <= LIMITS.maxLabel && !looksLikeValue(label);
}

// Keep a whitelist at the storage boundary, even for messages from our own detector.
export async function captureDraft(owner, message) {
  const drafts = await entries('drafts');
  const old = drafts[owner.id];
  if (!old && !message.first) return false;
  if (old && old.revision >= message.revision) return true;
  const fields = message.fields.filter(f => Number.isSafeInteger(f.key)).map(f => {
    const key = f.key;
    const label = validLabel(f.label) ? cleanLabel(f.label) : 'Field ' + key;
    if (f.checkbox === true) {
      return { key, label, checkbox: true, toggled: typeof f.toggled === 'boolean' ? f.toggled : null };
    }
    return { key, label, checkbox: false, category: validLabel(f.category) ? cleanLabel(f.category) : '',
      selected: f.selected === true };
  });
  const revision = message.revision;
  const snapshot = await seal(await writeKey(), ['draft', owner.id, revision],
    { ...owner, revision, fields, updatedAt: new Date().toISOString() });
  drafts[owner.id] = { revision, snapshot };
  if (old?.edits) drafts[owner.id].edits = old.edits;
  await chrome.storage.local.set({ drafts });
  return true;
}

export async function editDraft(id, key, edit) {
  const drafts = await entries('drafts');
  const draft = drafts[id] && await openDraft(await readKey(), id, drafts[id]);
  const field = draft?.fields.find(f => f.key === key);
  if (!field) throw Error('This field is no longer available.');
  if (field.checkbox && ('selected' in edit || 'toggled' in edit)) throw Error('Checkbox interactions are read-only.');
  const patch = {};
  if ('name' in edit) {
    const name = cleanLabel(edit.name);
    if (!validLabel(name)) throw Error('Enter a field name of up to 40 characters, without personal details.');
    patch.name = name;
  }
  if (typeof edit.selected === 'boolean') patch.selected = edit.selected;
  draft.edits[key] = { ...draft.edits[key], ...patch };
  drafts[id].edits = await seal(await writeKey(), ['edits', id], draft.edits);
  await chrome.storage.local.set({ drafts });
}

export function confirmedFields(draft) {
  const categories = [], checkboxInteractions = [];
  for (const field of draft.fields) {
    const edit = draft.edits[field.key] || {};
    if (field.checkbox) {
      checkboxInteractions.push({ label: edit.name || field.label, toggled: field.toggled ?? null });
      continue;
    }
    if (edit.selected ?? field.selected) categories.push(edit.name || field.category || field.label);
  }
  return { categories, checkboxInteractions };
}

// A single storage write moves a draft into history. All mutations run in the worker queue.
export async function finishDraft(id, confirm) {
  const drafts = await entries('drafts');
  const entry = drafts[id];
  if (!entry) throw Error('This draft has already been finished.');
  delete drafts[id];
  const update = { drafts };
  if (confirm) {
    const draft = await openDraft(await readKey(), id, entry);
    const record = newRecord({ domain: draft.domain, ...confirmedFields(draft),
      confirmedByUser: true, source: 'detected-confirmed' });
    update.records = await entries('records');
    await appendRecord(update.records, record);
  }
  await chrome.storage.local.set(update);
}
