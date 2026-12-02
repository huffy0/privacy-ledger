import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/detector/detector.js';
import { fieldNames } from '../extension/review/field-row.js';

test('classifies first, last, and full names independently and leaves unrelated labels intact', () => {
  globalThis.document = { getElementById: () => null };
  for (const [name, autocomplete, expected] of [
    ['first_name', '', 'First name'], ['familyName', '', 'Last name'], ['Surname', '', 'Last name'],
    ['nm', 'given-name', 'First name'], ['nm', 'family-name', 'Last name'], ['nm', 'name', 'Full name'],
    ['Full name', '', 'Full name'], ['First and last name', '', 'Full name'],
    ['Member reference', '', null], ['Pet name', '', null]
  ]) {
    const control = { name, getAttribute: key => key === 'autocomplete' ? autocomplete : null };
    assert.equal(globalThis.privacyLedgerFields.classify(control)?.category ?? null, expected, name);
  }
});

test('offers deduplicated confirmed labels without importing notes, entered values or consent answers', () => {
  const records = [{categories:['email address', 'Member ID'], checkboxInteractions:[{label:'Offers',toggled:true}],
    note:'private', consentChoices:[{type:'Analytics',choice:'Opted in'}]}, {categories:['member id','foo@bar.com']}];
  assert.deepEqual(fieldNames(['Email address'], records), ['Email address','Member ID','Offers','Analytics']);
});
