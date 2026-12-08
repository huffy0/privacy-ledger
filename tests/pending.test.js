import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { captureDraft, editDraft, finishDraft, readPending } from '../extension/storage/pending.js';

import { installStore, pass } from './helpers/vault.js';
import { listRecords } from '../extension/storage/storage.js';
import { lock, authenticate, setSession, defaults, access } from '../extension/storage/vault.js';
let store;
beforeEach(async () => { store = await installStore(); });
const owner = { id: 'document/1', domain: 'shop.example', tabId: 1, documentId: 'document', form: 1 };
const fields = [
  { key: 2, label: 'Email', category: 'Email address', selected: true, value: 'private@example.com' },
  { key: 3, label: 'Mobile', category: 'Phone number', selected: false },
  { key: 4, label: 'Member reference', selected: true },
  { key: 5, label: 'Send updates', checkbox: true, toggled: false, selected: true },
  { key: 6, label: 'Accept terms', checkbox: true, toggled: true, selected: false }
];
const start = () => captureDraft(owner, { first: true, revision: 1, fields });

test('captures labels and states only, preserves corrections through updates and confirms once', async () => {
  await start();
  await editDraft(owner.id, 4, {name: 'Membership ID'});
  await captureDraft(owner, { revision: 2, fields: fields.map(f => f.key === 2 ? {...f, selected: false} : f) });
  assert.equal(JSON.stringify(store).includes('private@example.com'), false);
  await finishDraft(owner.id, true);
  assert.deepEqual((await listRecords())[0].categories, ['Membership ID']);
  assert.deepEqual((await listRecords())[0].checkboxInteractions, [{label:'Send updates',toggled:false}, {label:'Accept terms',toggled:true}]);
  assert.deepEqual((await listRecords())[0].consentChoices, []);
  assert.deepEqual(await readPending(), {});
  await assert.rejects(finishDraft(owner.id, true));
  assert.equal((await listRecords()).length, 1);
});

test('late events cannot recreate a deleted draft or overwrite a newer revision', async () => {
  await start();
  await captureDraft(owner, { revision: 3, fields: [fields[0]] });
  await captureDraft(owner, { revision: 2, fields });
  assert.equal((await readPending())[owner.id].fields.length, 1);
  await finishDraft(owner.id, false);
  assert.equal(await captureDraft(owner, { revision: 4, fields }), false);
  assert.deepEqual(await readPending(), {});
  assert.deepEqual(store.records, {});
});

test('rejects value-like edits and falls back to a neutral label for unsafe metadata', async () => {
  await captureDraft(owner, {first:true, revision:1, fields:[{key:4,label:'user@example.com',selected:true}]});
  await assert.rejects(editDraft(owner.id, 4, {name:'4111 1111 1111 1111'}));
  assert.equal((await readPending())[owner.id].fields[0].label, 'Field 4');
});

test('two forms on the same site have independent drafts and a failed confirmation preserves both', async () => {
  await start();
  const other = { ...owner, id: 'document/7', form: 7 };
  await captureDraft(other, {first:true, revision:1, fields:[fields[1]]});
  await assert.rejects(finishDraft(other.id,true), /at least one/i);
  assert.equal(Object.keys(await readPending()).length, 2);
  await finishDraft(owner.id,false);
  assert.deepEqual(Object.keys(await readPending()), [other.id]);
});

test('keeps every offered checkbox on long forms, including ones with the same label', async () => {
  const boxes = Array.from({length: 25}, (_, key) => ({key, label:'Contact me', checkbox:true, toggled:key === 0}));
  await captureDraft(owner, {first:true, revision:1, fields:boxes});
  await finishDraft(owner.id,true);
  assert.equal((await listRecords())[0].checkboxInteractions.length, 25);
  assert.deepEqual((await listRecords())[0].checkboxInteractions[24], {label:'Contact me',toggled:false});
});

test('checkbox snapshots and edits cannot store the final answer', async () => {
  await start();
  const boxes = (await readPending())[owner.id].fields.filter(f => f.checkbox);
  assert.deepEqual(boxes.map(box => Object.keys(box).sort()), boxes.map(() => ['checkbox','key','label','toggled']));
  await assert.rejects(editDraft(owner.id, 6, {selected:true}), /read-only/);
  assert.deepEqual((await readPending())[owner.id].edits, {});
});

test('old drafts lose checkbox answers and overrides without inventing interaction history', async () => {
  const old = { ...owner, fields:[{key:4, label:'Other', selected:true},
    {key:5, label:'Updates', checkbox:true, selected:true}], edits:{4:{name:'Member ID'},5:{selected:false}} };
  store = await installStore({ drafts: { [owner.id]: { ...old, revision:1 } },
    records: [{id:'previous',updatedAt:'2000',consentChoices:[{type:'Updates',choice:'Ticked'}]}] });
  assert.deepEqual((await readPending())[owner.id].fields[1], {key:5,label:'Updates',checkbox:true,toggled:null});
  assert.deepEqual((await readPending())[owner.id].edits, {4:{name:'Member ID'}});
  await finishDraft(owner.id,true);
  assert.deepEqual((await listRecords())[0].checkboxInteractions, [{label:'Updates',toggled:null}]);
  assert.deepEqual((await listRecords())[1].consentChoices, [{type:'Updates',choice:'Ticked'}]);
});

test('renames mapped fields and checkboxes through capture, startup and confirmation', async () => {
  await start();
  await editDraft(owner.id, 2, { name: 'Work email' });
  await editDraft(owner.id, 6, { name: 'Website terms' });
  await captureDraft(owner, { revision: 2, fields });

  assert.deepEqual((await readPending())[owner.id].edits[6], { name: 'Website terms' });
  assert.equal((await readPending())[owner.id].fields.find(f => f.key === 6).label, 'Accept terms');
  await assert.rejects(editDraft(owner.id, 6, { name: 'Other', toggled: false }), /read-only/);
  await finishDraft(owner.id, true);
  assert.deepEqual((await listRecords())[0].categories, ['Work email', 'Member reference']);
  assert.deepEqual((await listRecords())[0].checkboxInteractions[1], { label: 'Website terms', toggled: true });
});

test('locked snapshots keep reviewer edits encrypted and survive a failed unlock', async () => {
  await start();
  await editDraft(owner.id,4,{name:'Library card'});
  const edits = structuredClone(store.drafts[owner.id].edits);
  await lock();
  await assert.rejects(readPending(), /Unlock/);
  await assert.rejects(listRecords(), /Unlock/);
  await captureDraft(owner,{revision:2,fields});
  assert.deepEqual(store.drafts[owner.id].edits, edits);
  for (const value of ['shop.example','Member reference','Library card',pass]) assert.ok(!JSON.stringify(store).includes(value));
  await assert.rejects(authenticate('incorrect password'));
  assert.ok(!await access());
  await setSession(await authenticate(pass),defaults,[1]);
  assert.equal((await readPending())[owner.id].edits[4].name,'Library card');
  await finishDraft(owner.id,true);
  assert.ok(!JSON.stringify(store).includes('Library card'));
});

test('swapped draft envelopes fail authentication and leave both drafts intact', async () => {
  await start();
  const other = {...owner,id:'another/1'};
  await captureDraft(other,{first:true,revision:1,fields});
  store.drafts[other.id].snapshot = store.drafts[owner.id].snapshot;
  await assert.rejects(finishDraft(other.id,true));
  assert.equal(Object.keys(store.drafts).length,2);
  assert.deepEqual(store.records,{});
});

test('expired session rejects access even if Chrome has delayed the idle alarm', async () => {
  const session = await access();
  await chrome.storage.session.set({ledgerAccess:{...session,deadline:Date.now()-1}});
  await assert.rejects(readPending(), /Unlock/);
  assert.equal(await access(),undefined);
});

test('failed migration leaves all original local data available for a retry', async () => {
  const local = chrome.storage.local;
  await local.remove('vault');
  await local.set({records:[{id:'prior',domain:'example.net'}], drafts:{}});
  const original = await local.get(null);
  const write = local.set;
  local.set = async () => { throw Error('storage full'); };
  const { setup } = await import('../extension/storage/vault.js');
  await assert.rejects(setup(pass), /storage full/);
  assert.deepEqual(await local.get(null),original);
  local.set = write;
  await setSession(await setup(pass),defaults,[1]);
  assert.deepEqual((await listRecords())[0],original.records[0]);
});

test('sentence-length checkbox labels survive capture, rename and confirmation', async () => {
  const label = 'Send me emails about new arrivals, hot items, daily savings and more.';
  const renamed = 'Email me about new arrivals and daily savings at this store.';
  await captureDraft(owner, { first: true, revision: 1, fields: [
    { key: 1, label, checkbox: true, toggled: false }, fields[0]
  ] });
  assert.equal((await readPending())[owner.id].fields[0].label, label);
  await assert.rejects(editDraft(owner.id, 2, { name: renamed }), /40 characters/);
  await assert.rejects(editDraft(owner.id, 1, { name: 'a'.repeat(161) }), /160 characters/);
  await editDraft(owner.id, 1, { name: renamed });
  await finishDraft(owner.id, true);
  assert.deepEqual((await listRecords())[0].checkboxInteractions, [{ label: renamed, toggled: false }]);
});
