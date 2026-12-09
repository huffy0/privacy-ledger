import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findDeletionGuidance } from '../extension/policy/deletion.js';
import { checkReply, formatResultsText } from '../extension/policy/prompt.js';

test('quotes the settings path, steps and retention exception from the source', () => {
  const lines = [
    'To delete your personal data, go to Settings > Privacy.',
    'Select “Erase personal data”.',
    'Confirm the request.',
    'We may retain tax records for six years.'
  ];
  assert.deepEqual(findDeletionGuidance(lines.join('\n')), { status: 'instructions', quotes: lines });
});

test('connects an explicit rights procedure to deletion, without borrowing an unrelated contact', () => {
  const right = 'You can ask us to delete your personal information.';
  const marketing = 'Email marketing@example.org to unsubscribe.';
  const route = 'To exercise any of these rights, email privacy@example.org with the subject “Privacy request”.';
  assert.deepEqual(findDeletionGuidance([right, marketing, route].join(' ')), {
    status: 'instructions', quotes: [right, route]
  });
  assert.deepEqual(findDeletionGuidance(right + ' ' + marketing), { status: 'mentioned', quotes: [right] });
});

test('an account-only procedure preserves the distinction from erasing personal data', () => {
  const lines = ['Delete your account in Settings.', 'We may keep your billing records.'];
  assert.deepEqual(findDeletionGuidance(lines.join(' ')), { status: 'account', quotes: lines });
});

test('retention, cookie settings, and generic contacts do not supply data deletion instructions', () => {
  for (const text of [
    'We automatically delete your personal data after 30 days.',
    'Your data is automatically deleted when the retention period ends.',
    'You can delete your cached data and cookies in browser settings.',
    'For any other questions, contact privacy@example.org.',
    'You can update your data in Settings.'
  ]) assert.equal(findDeletionGuidance(text).status, 'missing', text);
});

test('recognizes a deletion heading followed by steps', () => {
  const lines = ['Data deletion', '1. Visit our request form.', '2. Select “Request erasure”.', 'Include your account ID.'];
  assert.deepEqual(findDeletionGuidance(lines.join('\n')), { status: 'instructions', quotes: lines });
});

test('pasted AI output cannot supply a deletion contact absent from the source', () => {
  const policy = 'We outline below how we use data. '.repeat(7) + 'You may request erasure of your personal data.';
  const reply = JSON.stringify({ topics: [{ id:'rights', status:'found', summary:'Email invented@example.org.',
    quotes:['You may request erasure of your personal data.'] }] });
  const result = checkReply({ policyText:policy, reply });
  assert.equal(result.deletion.status, 'mentioned');
  assert(!result.deletion.quotes.join(' ').includes('invented@'));
  assert(formatResultsText(result).includes('How to delete your data'));
});
