import { cleanLabel, looksLikeValue, LIMITS } from './validate.js';

import { entries, openDraft, readKey, writeKey } from './vault.js';
import { attachCopy, cleanCopy, documentKey, noticeEvidence, validTakeaways } from '../shared/notice-data.js';
import { seal, unseal } from './crypto.js';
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

function validLabel(label, maxLength = LIMITS.maxLabel) {
  return typeof label === 'string' && label.trim() && label.length <= maxLength && !looksLikeValue(label);
}

// Keep a whitelist at the storage boundary, even for messages from our own detector.
export async function captureDraft(owner, message) {
  const drafts = await entries('drafts');
  const old = drafts[owner.id];
  if (!old && !message.first) return false;
  if (old && old.revision >= message.revision) return true;
  const fields = message.fields.filter(f => Number.isSafeInteger(f.key)).map(f => {
    const key = f.key;
    const maxLength = f.checkbox === true ? LIMITS.maxCheckboxLabel : LIMITS.maxLabel;
    const label = validLabel(f.label, maxLength) ? cleanLabel(f.label) : 'Field ' + key;
    if (f.checkbox === true) {
      return { key, label, checkbox: true, toggled: typeof f.toggled === 'boolean' ? f.toggled : null };
    }
    return { key, label, checkbox: false, category: validLabel(f.category) ? cleanLabel(f.category) : '',
      selected: f.selected === true };
  });
  const revision = message.revision;
  const evidence = noticeEvidence(message);
  const snapshot = await seal(await writeKey(), ['draft', owner.id, revision],
    { ...owner, revision, fields, ...(evidence && { evidence }), updatedAt: new Date().toISOString() });
  drafts[owner.id] = { revision, snapshot };
  if (old?.copies) drafts[owner.id].copies = old.copies;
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
    const maxLength = field.checkbox ? LIMITS.maxCheckboxLabel : LIMITS.maxLabel;
    if (!validLabel(name, maxLength)) throw Error(`Enter a field name of up to ${maxLength} characters, without personal details.`);
    patch.name = name;
  }
  if (typeof edit.selected === 'boolean') patch.selected = edit.selected;
  draft.edits[key] = { ...draft.edits[key], ...patch };
  drafts[id].edits = await seal(await writeKey(), ['edits', id], draft.edits);
  await chrome.storage.local.set({ drafts });
}

// Copies requested by the reviewer survive write-only captures while the ledger is locked.
export async function saveDocumentCopy(kind, id, key, input, expectedSavedAt) {
  if (!key || typeof key !== 'string') throw Error('The document could not be saved.');
  let copy;
  function attach(receipt) {
    const doc = receipt.evidence?.notices.flatMap(n => n.documents).find(d => documentKey(d) === key);
    if (!doc) throw Error('This document is no longer linked to the receipt.');
    if (expectedSavedAt) {
      if (doc.copy?.savedAt !== expectedSavedAt || doc.copy.takeaways || !validTakeaways(input?.takeaways)) {
        throw Error('The saved copy changed. Reopen it to see the latest version.');
      }
      copy = { ...doc.copy, takeaways: input.takeaways };
    } else {
      if (doc.copy) throw Error('This receipt already has a dated copy of the document.');
      copy = cleanCopy({ ...input, savedAt: new Date().toISOString() });
      if (!copy) throw Error('The document could not be saved.');
    }
    attachCopy(receipt.evidence, key, copy);
  }
  const reader = await readKey();
  if (kind === 'draft') {
    const drafts = await entries('drafts');
    const entry = drafts[id];
    if (!entry) throw Error('Reopen the receipt in History to save this copy.');
    const draft = await openDraft(reader, id, entry);
    attach(draft);
    const copies = entry.copies ? await unseal(reader, ['copies', id], entry.copies) : {};
    copies[key] = copy;
    entry.copies = await seal(await writeKey(), ['copies', id], copies);
    await chrome.storage.local.set({ drafts });
  } else if (kind === 'record') {
    const records = await entries('records');
    if (!records[id]) throw Error('This record is no longer available.');
    const record = await unseal(reader, ['record', id], records[id]);
    attach(record);
    await appendRecord(records, record);
    await chrome.storage.local.set({ records });
  } else throw Error('Unknown receipt.');
  return copy.savedAt;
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
  return { categories, checkboxInteractions, evidence: draft.evidence };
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
