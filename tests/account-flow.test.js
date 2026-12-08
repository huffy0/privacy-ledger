import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/detector/detector.js';
import '../extension/detector/account-flow.js';

const { classify } = globalThis.privacyLedgerFields;
const { identifier, includeIdentifier, screen } = globalThis.privacyLedgerAccount;
globalThis.document = { title: '', getElementById: () => null, querySelectorAll: () => [] };

function input(label, autocomplete = '', type = 'text') {
  const attributes = { type, autocomplete, 'aria-label': label };
  return { type, autocomplete, getAttribute: key => attributes[key] || null };
}
function form(heading) {
  const title = { textContent: heading, getClientRects: () => [1], getAttribute: () => null };
  return { querySelectorAll: selector => selector.startsWith('h1') ? [title] : [] };
}

test('email and phone labels override a credential autofill hint', () => {
  assert.equal(classify(input('Email', 'username')).category, 'Email address');
  assert.equal(classify(input('', 'username', 'email')).category, 'Email address');
  assert.equal(classify(input('Mobile phone', 'username')).category, 'Phone number');
  assert.equal(classify(input('Username', 'username')).category, 'Username');
});

test('identifies the two branches and leaves ordinary contact forms eligible', () => {
  const shared = [input('Phone or Email', 'username')];
  assert.equal(screen(form('Sign in or create your account'), shared), 'combined');
  assert.equal(screen(form('Sign in'), shared), 'login');
  assert.equal(screen(form('Welcome back'), [input('Password', 'current-password', 'password')]), 'login');
  assert.equal(screen(form('Create your Example account'), [input('First name'), input('Phone number')]), 'signup');
  assert.equal(screen(form('Contact us'), [input('Email')]), '');
});

test('the handoff contains only the category of a completed contact identifier', () => {
  for (const [value, category] of [['sample@example.test','Email address'], ['+1 (202) 555-0148','Phone number'], ['unfinished','']]) {
    assert.equal(identifier({ type: 'text', value }), category);
  }
});

test('carries a static email once and preserves a separately labelled username', () => {
  const contact = 'Email address';
  const fields = [{ key: 1, category: 'Username', selected: false }];
  const carried = includeIdentifier(fields, [input('Choose a username','username')], contact);
  assert.deepEqual(carried.map(f => [f.category, f.selected]), [[contact,true],['Username',false]]);
  const alias = includeIdentifier([{ key: 1, category: 'Username' }], [input('','username')], contact);
  assert.deepEqual(alias.map(f => [f.key,f.category,f.selected]), [[1,contact,true]]);
  const existing = includeIdentifier([{ key: 2, category: contact }], [input('Email')], contact);
  assert.deepEqual(existing.map(f => [f.key,f.category,f.selected]), [[2,contact,true]]);
});
