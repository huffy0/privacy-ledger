import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localTakeaways, setLocalAI } from '../extension/policy/local-ai.js';
import { calendarFile, calendarLink, revisitDescription } from '../extension/shared/calendar.js';
import { documentKey } from '../extension/shared/notice-data.js';
import { installStore } from './helpers/vault.js';
import { captureDraft, getDraft, finishDraft, saveDocumentCopy } from '../extension/storage/pending.js';
import { listRecords } from '../extension/storage/storage.js';

test('AI is opt-in, local only, and returns at most three bullets', async t => {
  const source = t.mock.fn(() => ({ text:'Receipt retention: six years after closure.' }));
  let closed = 0;
  const api = { availability: t.mock.fn(async () => 'available'), create: async options => {
    assert.equal(options.type, 'key-points');
    return { summarize: async text => { assert.equal(text, 'Receipt retention: six years after closure.'); return '- First\n  continues\n* Second\n• Third\n- Fourth'; },
      destroy: () => closed++ };
  } };
  globalThis.Summarizer = api;
  try {
    setLocalAI(false);
    await assert.rejects(localTakeaways(source), /Enable local AI/);
    assert.equal(source.mock.callCount(), 0);
    assert.equal(api.availability.mock.callCount(), 0);
    setLocalAI(true);
    assert.deepEqual(await localTakeaways(source), ['First continues','Second','Third']);
    assert.equal(closed, 1);
    api.availability = () => 'unavailable';
    await assert.rejects(localTakeaways(source), /unavailable/);
  } finally { delete globalThis.Summarizer; setLocalAI(false); }
});

test('inline takeaways survive draft recapture and confirmation, and a retry preserves the original copy', async () => {
  const stored = await installStore();
  const doc = { title:'Notice', inline:{ text:'Only receipt categories are retained.' } };
  const owner = { id:'doc/2', domain:'example.com', form:1, tabId:3, documentId:'doc' };
  const snapshot = { first:true, revision:1, observedAt:new Date().toISOString(), fields:[],
    notices:[{wording:'Privacy notice', documents:[doc]}] };
  await captureDraft(owner, snapshot);
  const key = documentKey(doc);
  const time = await saveDocumentCopy('draft', owner.id, key, { format:'text', text:doc.inline.text });
  const takeaways = ['Receipt categories are retained.'];
  await saveDocumentCopy('draft', owner.id, key, {text:'different', takeaways}, time);
  await captureDraft(owner, {...snapshot, first:false, revision:2});
  const copy = (await getDraft(owner.id)).evidence.notices[0].documents[0].copy;
  assert.deepEqual(copy,{format:'text', text:doc.inline.text, savedAt:time, takeaways});
  await finishDraft(owner.id,true);
  assert.deepEqual((await listRecords())[0].evidence.notices[0].documents[0].copy,copy);
  assert(!JSON.stringify(stored).includes(takeaways[0]));
});

test('calendar links and ICS carry the chosen instant and the reviewed description', () => {
  const description = revisitDescription({ domain:'example.com', categories:['Email address'], consentChoices:[] });
  assert.match(description,/Email address/);
  const event = { title:'Review, receipt', description:description + '\nA;B\\C ' + 'é'.repeat(90),
    start:new Date('2027-01-01T19:30:00Z'), end:new Date('2027-01-01T19:45:00Z') };
  const google = new URL(calendarLink('google',event)).searchParams;
  assert.equal(google.get('details'),event.description);
  assert.equal(google.get('dates'),'20270101T193000Z/20270101T194500Z');
  const outlook = new URL(calendarLink('outlook',event)).searchParams;
  assert.equal(outlook.get('body'),event.description);
  assert.equal(outlook.get('startdt'),event.start.toISOString());
  const file = calendarFile(event);
  assert(file.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  const unfolded = file.replaceAll('\r\n ','');
  assert(unfolded.includes('SUMMARY:Review\\, receipt\r\n'));
  assert(unfolded.includes('\\nA\\;B\\\\C'));
  assert(unfolded.includes('DTEND:20270101T194500Z'));
});

test('download progress is shown only when Chrome reports a needed or ongoing download', async () => {
  let availability = 'downloadable';
  globalThis.Summarizer = {
    availability: async () => availability,
    create: async ({ monitor }) => {
      monitor?.({ addEventListener(type, listener) {
        assert.equal(type, 'downloadprogress');
        listener({ loaded: 0.5 });
      } });
      return { summarize: async () => '- Local result', destroy() {} };
    }
  };
  setLocalAI(true);
  try {
    for (const state of ['downloadable', 'downloading', 'available', 'available']) {
      availability = state;
      const messages = [];
      await localTakeaways(() => ({ text: 'Local policy text' }), msg => messages.push(msg));
      assert.equal(messages.some(msg => msg.includes('Downloading')), state !== 'available');
      assert(messages.includes('Summarizing on this device…'));
    }
  } finally { delete globalThis.Summarizer; setLocalAI(false); }
});
