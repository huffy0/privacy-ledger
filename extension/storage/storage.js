import { validateDraft } from './validate.js';

const KEY = 'records';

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

async function readAll() {
  const data = await chrome.storage.local.get(KEY);
  return Array.isArray(data[KEY]) ? data[KEY] : [];
}

async function writeAll(records) {
  await chrome.storage.local.set({ [KEY]: records });
}

function checked(draft) {
  const result = validateDraft(draft);
  if (!result.ok) throw new ValidationError(result.errors);
  return result.value;
}

export function listRecords() {
  return enqueue(async () => {
    const records = await readAll();
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });
}

export function addRecord(draft) {
  return enqueue(async () => {
    const value = checked(draft);
    const now = new Date().toISOString();
    const record = { id: crypto.randomUUID(), ...value, createdAt: now, updatedAt: now };
    const records = await readAll();
    records.push(record);
    await writeAll(records);
    return record;
  });
}


// update a record by id, preserving the source and createdAt fields, and setting confirmedByUser to true
export function updateRecord(id, draft) {
  return enqueue(async () => {
    const records = await readAll();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) throw new Error('Record not found.');
    const existing = records[index];
    const value = checked({ ...draft, source: existing.source, confirmedByUser: true });
    records[index] = { ...existing, ...value, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
    await writeAll(records);
    return records[index];
  });
}

export function deleteRecord(id) {
  return enqueue(async () => {
    const records = await readAll();
    await writeAll(records.filter((r) => r.id !== id));
  });
}

export function deleteAll() {
  return enqueue(() => writeAll([]));
}

export async function exportRecords() {
  const records = await listRecords();
  return JSON.stringify({ exportedAt: new Date().toISOString(), records }, null, 2);
}