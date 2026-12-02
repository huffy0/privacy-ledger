import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';


import { installStore } from './helpers/vault.js';
let store;
const { addRecord, listRecords, updateRecord, deleteRecord, deleteAll, exportRecords, ValidationError } =
  await import('../extension/storage/storage.js');
const { validateDraft, looksLikeValue } = await import('../extension/storage/validate.js');

beforeEach(async () => {
  store = await installStore();
});

const base = { domain: 'shop.example', categories: ['Email address', 'Date of birth'] };

test('looksLikeValue flags emails and long numbers only', () => {
  assert.equal(looksLikeValue('jane@example.com'), true);
  assert.equal(looksLikeValue('416-555-0199'), true);
  assert.equal(looksLikeValue('4111 1111 1111 1111'), true);
  assert.equal(looksLikeValue('Email address'), false);
  assert.equal(looksLikeValue('Loyalty number'), false);
  assert.equal(looksLikeValue('signed up 2026-11-24'), false);
});

test('rejects value-like categories and notes', async () => {
  await assert.rejects(addRecord({ ...base, categories: ['jane@example.com'] }), ValidationError);
  await assert.rejects(addRecord({ ...base, categories: ['4111111111111111'] }), ValidationError);
  await assert.rejects(addRecord({ ...base, note: 'my number is 416 555 0199' }), ValidationError);
  assert.deepEqual(await listRecords(), []);
});

test('drops unknown fields so values cannot slip in', async () => {
  const rec = await addRecord({ ...base, values: { email: 'jane@example.com' }, password: 'hunter2' });
  assert.deepEqual(
    Object.keys(rec).sort(),
    ['categories', 'consentChoices', 'createdAt', 'domain', 'id', 'note', 'source', 'updatedAt'],
  );
  assert.equal(JSON.stringify(store).includes('@'), false);
  assert.equal(JSON.stringify(store).includes('hunter2'), false);
});

test('detected records need user confirmation, and the flag is not stored', async () => {
  await assert.rejects(addRecord({ ...base, source: 'detected-confirmed' }), ValidationError);
  const rec = await addRecord({ ...base, source: 'detected-confirmed', confirmedByUser: true });
  assert.equal(rec.source, 'detected-confirmed');
  assert.equal('confirmedByUser' in rec, false);
});

test('requires a valid domain and at least one item', () => {
  assert.equal(validateDraft({ categories: ['Full name'] }).ok, false);
  assert.equal(validateDraft({ domain: 'not a domain!', categories: ['Full name'] }).ok, false);
  assert.equal(validateDraft({ domain: 'a.example' }).ok, false);
  assert.equal(validateDraft({ domain: 'A.Example', categories: ['Full name'] }).value.domain, 'a.example');
});

test('dedupes categories ignoring case and keeps one choice per consent type', () => {
  const result = validateDraft({
    domain: 'a.example',
    categories: ['Email address', 'email address', ' Full  name '],
    consentChoices: [
      { type: 'Marketing emails', choice: 'Opted in' },
      { type: 'marketing emails', choice: 'Opted out' },
    ],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.categories, ['Email address', 'Full name']);
  assert.deepEqual(result.value.consentChoices, [{ type: 'marketing emails', choice: 'Opted out' }]);
});

test('rejects unknown consent choices', () => {
  const result = validateDraft({ domain: 'a.example', consentChoices: [{ type: 'Marketing emails', choice: 'Maybe' }] });
  assert.equal(result.ok, false);
});

test('add, list, update and delete a record', async () => {
  const a = await addRecord(base);
  const b = await addRecord({ domain: 'other.example', categories: ['Username'] });
  assert.equal((await listRecords()).length, 2);

  const updated = await updateRecord(a.id, { domain: 'shop.example', categories: ['Email address'], note: 'Checked later' });
  assert.equal(updated.id, a.id);
  assert.equal(updated.createdAt, a.createdAt);
  assert.deepEqual(updated.categories, ['Email address']);
  assert.equal(updated.source, 'manual');

  await deleteRecord(b.id);
  const left = await listRecords();
  assert.equal(left.length, 1);
  assert.equal(left[0].id, a.id);

  await deleteAll();
  assert.deepEqual(await listRecords(), []);
});

test('editing a detected record keeps its source and stays valid', async () => {
  const rec = await addRecord({ ...base, source: 'detected-confirmed', confirmedByUser: true });
  const updated = await updateRecord(rec.id, { domain: 'shop.example', categories: ['Full name'] });
  assert.equal(updated.source, 'detected-confirmed');
});

test('update of a missing record fails', async () => {
  await assert.rejects(updateRecord('nope', base), /not found/i);
});

test('quick consecutive saves do not overwrite each other', async () => {
  await Promise.all([
    addRecord({ domain: 'a.example', categories: ['Full name'] }),
    addRecord({ domain: 'b.example', categories: ['Full name'] }),
    addRecord({ domain: 'c.example', categories: ['Full name'] }),
  ]);
  assert.equal((await listRecords()).length, 3);
});

test('export contains records and no extra data', async () => {
  await addRecord(base);
  const parsed = JSON.parse(await exportRecords());
  assert.equal(parsed.records.length, 1);
  assert.deepEqual(Object.keys(parsed).sort(), ['exportedAt', 'records']);
});

test('checkbox-only records preserve observations through edits and JSON export', async () => {
  const interactions = [{label:'Send updates',toggled:false}, {label:'Share profile',toggled:true}];
  const rec = await addRecord({source:'detected-confirmed',confirmedByUser:true,domain:'shop.example',
    checkboxInteractions:interactions.map(c => ({...c, checked:true}))});
  await updateRecord(rec.id, {domain:rec.domain,note:'Reviewed',checkboxInteractions:[]});
  const [saved] = JSON.parse(await exportRecords()).records;
  assert.deepEqual(saved.checkboxInteractions, interactions);
  assert.deepEqual(saved.consentChoices, []);
});
