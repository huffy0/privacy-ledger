import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/detector/detector.js';

const { isUtilityControl, worthRecording } = globalThis.privacyLedgerFields;
globalThis.document = { getElementById: () => null };
const control = ({ name = '', type = '', label = '', placeholder = '', role = '', autocomplete = '' } = {}) => ({
  name, id: '',
  getAttribute: key => ({ type, 'aria-label': label, placeholder, role, autocomplete }[key] || null),
});

test('search boxes and rename boxes are page controls', () => {
  assert.equal(isUtilityControl(control({ type: 'search' })), true);
  assert.equal(isUtilityControl(control({ role: 'searchbox' })), true);
  assert.equal(isUtilityControl(control({ name: 'q' })), true);
  assert.equal(isUtilityControl(control({ label: 'Rename' })), true);
  assert.equal(isUtilityControl(control({ placeholder: 'Search in Drive' })), true);
});

test('real form fields are never treated as page controls', () => {
  assert.equal(isUtilityControl(control({ label: 'Email address' })), false);
  assert.equal(isUtilityControl(control({ name: 'search_email' })), false, 'a recognised category wins');
  assert.equal(isUtilityControl(control({ autocomplete: 'tel' })), false);
  assert.equal(isUtilityControl(control({ label: 'Member reference' })), false);
  assert.equal(isUtilityControl(control({ label: 'Pet name' })), false);
});

test('a lone unrecognised field does not start a draft', () => {
  const lone = [{ key: 1, label: 'Rename', category: '', checkbox: false, selected: true }];
  assert.equal(worthRecording(lone), false);
  assert.equal(worthRecording([]), false);
});

test('a recognised field, a checkbox, a notice or two fields do start one', () => {
  const unknown = { label: 'Member reference', category: '', checkbox: false };
  assert.equal(worthRecording([{ ...unknown, category: 'Phone number' }]), true);
  assert.equal(worthRecording([{ ...unknown, checkbox: true }]), true);
  assert.equal(worthRecording([unknown], 1), true);
  assert.equal(worthRecording([unknown, { ...unknown, label: 'Other' }]), true);
});
