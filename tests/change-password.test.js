import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installStore, pass } from './helpers/vault.js';
import { access, authenticate, changePassword, defaults, setSession } from '../extension/storage/vault.js';
import { captureDraft, editDraft, getDraft } from '../extension/storage/pending.js';
import { addRecord, listRecords } from '../extension/storage/storage.js';

let store;
const next = 'replacement test passphrase';
beforeEach(async () => { store = await installStore(); });

test('password change preserves encrypted data and supports captures before the next unlock', async () => {
  const owner = { id:'doc/1', domain:'sample.example', form:1, tabId:2, documentId:'doc' };
  const fields = [{key:1,label:'Member number',selected:true}];
  await captureDraft(owner, {first:true,revision:1,fields});
  await editDraft(owner.id,1,{name:'Member ID'});
  const record = await addRecord({domain:'sample.example',categories:['Email address']});
  const before = structuredClone(store);
  const previousAccess = await access();

  await changePassword(pass,next);
  assert.deepEqual(store.records,before.records);
  assert.deepEqual(store.drafts,before.drafts);
  assert.deepEqual(store.vault.settings,before.vault.settings);
  assert.equal(store.vault.keys.publicKey,before.vault.keys.publicKey);
  assert.notEqual(store.vault.keys.salt,before.vault.keys.salt);
  assert.ok(!await access());
  // Simulate an interrupted session cleanup immediately after the new credential was committed.
  await chrome.storage.session.set({ledgerAccess:previousAccess});
  assert.ok(!await access());
  await assert.rejects(authenticate(pass));
  await captureDraft(owner,{revision:2,fields});
  await setSession(await authenticate(next),defaults,[1]);
  assert.deepEqual(await listRecords(),[record]);
  assert.equal((await getDraft(owner.id)).edits[1].name,'Member ID');
});

test('wrong password, empty replacement and a failed write preserve the active credential', async () => {
  const original = structuredClone(store);
  await assert.rejects(changePassword('incorrect',next));
  await assert.rejects(changePassword(pass,'   '));
  chrome.storage.local.set = async () => { throw Error('Write failed'); };
  await assert.rejects(changePassword(pass,next),/Write failed/);
  assert.deepEqual(store,original);
  assert.equal((await access()).secret,await authenticate(pass));
});
