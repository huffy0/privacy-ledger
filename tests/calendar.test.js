import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarFile, calendarLink, revisitDescription } from '../extension/shared/calendar.js';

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
