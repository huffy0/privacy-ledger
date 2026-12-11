import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installStore, pass } from './helpers/vault.js';
import { captureDraft, finishDraft, getDraft, saveDocumentCopy } from '../extension/storage/pending.js';
import { listRecords, updateRecord, exportRecords } from '../extension/storage/storage.js';
import { authenticate, setSession, defaults, lock } from '../extension/storage/vault.js';
import { documentKey, documentUrl, noticeEvidence } from '../extension/shared/notice-data.js';

const at = '2026-12-01T10:30:00.000Z';
const url = 'https://example.com/terms?version=3';
const owner = { id:'doc/1', domain:'example.com', form:1, tabId:3, documentId:'doc' };
const notice = {wording:'I accept the terms', requirement:'native', choice:{initial:false,checked:false,toggled:false},
  documents:[{title:'Terms',url}]};
const snapshot = {first:true, revision:1, observedAt:at, fields:[], notices:[notice]};

test('only safe link schemes and whitelisted receipt properties reach storage', () => {
  for (const raw of ['javascript:alert(0)','data:text/html,a','https://user:pw@example.com/',url+'&token=secret']) assert.equal(documentUrl(raw),'');
  assert.equal(documentUrl(url),url);
  const e = noticeEvidence({...snapshot,notices:[{...notice,choice:{...notice.choice,value:'secret'},documents:[
    {title:'Terms',url,copy:{format:'text',text:'forged',savedAt:at}}]}]});
  assert.equal(e.submittedAt,null);
  assert.deepEqual(e.notices[0].choice,notice.choice);
  assert.deepEqual(e.notices[0].documents,[{title:'Terms',url}]);
});

test('explicit copies survive locked updates, submission, confirmation, history edits and export', async () => {
  const stored = await installStore();
  await captureDraft(owner,snapshot);
  await assert.rejects(saveDocumentCopy('draft',owner.id,'https://other.example/',{format:'text',text:'no'}));
  const savedAt = await saveDocumentCopy('draft',owner.id,url,{format:'text',text:'Terms edition 3',takeaways:['Old client payload']});
  await assert.rejects(saveDocumentCopy('draft',owner.id,url,{format:'text',text:'Later edition'}), /already has/);
  await lock();
  const submitted = {...notice,choice:{initial:false,checked:true,toggled:true}};
  await captureDraft(owner,{...snapshot,revision:2,first:false,notices:[submitted],submittedAt:at});
  assert.ok(!JSON.stringify(stored).includes('Terms edition'));
  await setSession(await authenticate(pass),defaults,[1]);
  const d = await getDraft(owner.id);
  assert.deepEqual(d.evidence.notices[0].documents[0].copy,{format:'text',text:'Terms edition 3',savedAt});
  await finishDraft(owner.id,true);
  const [r] = await listRecords();
  await updateRecord(r.id,{domain:r.domain,note:'Reviewed',evidence:null});
  const [exported] = JSON.parse(await exportRecords()).records;
  assert.deepEqual(exported.evidence,d.evidence);
  assert.deepEqual(exported.evidence.notices[0].choice,{initial:false,checked:true,toggled:true});
});

test('an abandoned form can retain a notice with no checkbox and save a PDF copy later in History', async () => {
  const stored = await installStore();
  await captureDraft(owner,{...snapshot,notices:[{wording:'See our Privacy Policy',documents:[{title:'Policy',url}]}]});
  await finishDraft(owner.id,true);
  let [r] = await listRecords();
  assert.equal(r.evidence.submittedAt,null);
  assert.equal(r.evidence.notices[0].choice,undefined);
  const data=btoa('%PDF-1.4\nexample');
  await saveDocumentCopy('record',r.id,url,{format:'pdf',data});
  [r] = await listRecords();
  assert.equal(r.evidence.notices[0].documents[0].copy.data,data);
  assert.ok(!JSON.stringify(stored).includes(data));
});

test('preserves older saved summaries during receipt edits and exports', async () => {
  const copy = { format: 'text', text: 'Terms edition 2', savedAt: at, takeaways: ['Earlier summary'] };
  const evidence = { observedAt: at, notices: [{ ...notice, documents: [{ title: 'Terms', url, copy }] }] };
  await installStore({ records: [{ id: 'older', domain: owner.domain, updatedAt: at, categories: [],
    source: 'detected-confirmed', evidence }] });
  await updateRecord('older', { domain: owner.domain, note: 'Reviewed' });
  const [record] = JSON.parse(await exportRecords()).records;
  assert.deepEqual(record.evidence.notices[0].documents[0].copy, copy);
});

test('a saved inline excerpt survives recapture and confirmation', async () => {
  await installStore();
  const doc = { title: 'Notice', inline: { text: 'Receipt categories are retained.', partial: true } };
  const capture = { ...snapshot, notices: [{ ...notice, documents: [doc] }] };
  await captureDraft(owner, capture);
  const savedAt = await saveDocumentCopy('draft', owner.id, documentKey(doc), { format: 'text', ...doc.inline });
  await captureDraft(owner, { ...capture, revision: 2, first: false });
  await finishDraft(owner.id, true);
  const [record] = await listRecords();
  assert.deepEqual(record.evidence.notices[0].documents[0].copy, { format: 'text', ...doc.inline, savedAt });
});
