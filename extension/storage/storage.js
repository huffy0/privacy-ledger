import { validateDraft } from './validate.js';

import { entries, readKey, writeKey } from './vault.js';
import { seal, unseal } from './crypto.js';

export class ValidationError extends Error {
  constructor(errors) {
    super(errors.join(' '));
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

// all operations are serialized to avoid race conditions with the storage API
let queue = Promise.resolve();
function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

function checked(draft) {
  const result = validateDraft(draft);
  if (!result.ok) throw new ValidationError(result.errors);
  return result.value;
}

export function listRecords() {
  return enqueue(async () => {
    const reader = await readKey();
    const records = await Promise.all(Object.entries(await entries('records')).map(([id, item]) =>
      unseal(reader, ['record', id], item)));
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });
}

export function newRecord(draft) {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), ...checked(draft), createdAt: now, updatedAt: now };
}

export async function appendRecord(records, record) {
  records[record.id] = await seal(await writeKey(), ['record', record.id], record);
}

export function addRecord(draft) {
  return enqueue(async () => {
    const record = newRecord(draft);
    const records = await entries('records');
    await appendRecord(records, record);
    await chrome.storage.local.set({ records });
    return record;
  });
}

export function updateRecord(id, draft) {
  return enqueue(async () => {
    const records = await entries('records');
    if (!Object.hasOwn(records, id)) throw Error('Record not found.');
    const existing = await unseal(await readKey(), ['record', id], records[id]);
    const value = checked({ ...draft, evidence: existing.evidence, checkboxInteractions: existing.checkboxInteractions,
      source: existing.source, confirmedByUser: true });
    const record = { ...existing, ...value, updatedAt: new Date().toISOString() };
    await appendRecord(records, record);
    await chrome.storage.local.set({ records });
    return record;
  });
}

export function deleteRecord(id) {
  return enqueue(async () => {
    const records = await entries('records');
    delete records[id];
    await chrome.storage.local.set({ records });
  });
}

export function deleteAll() {
  return enqueue(() => chrome.storage.local.set({ records: {} }));
}

export async function exportRecords() {
  const records = await listRecords();
  return JSON.stringify({ exportedAt: new Date().toISOString(), records }, null, 2);
}