import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_RUN, EMPTY_STATE } from '../extension/shared/intro-text.js';

const all = [...FIRST_RUN, ...EMPTY_STATE];

test('first-run text is honest about what is watched and what is kept', () => {
  const text = FIRST_RUN.join(' ');
  assert.match(text, /never stores what you type/);
  assert.match(text, /every website you visit/, 'says it watches all sites');
  assert.match(text, /encrypted/);
  assert.match(text, /delete/);
});

test('empty state tells a beginner what to do next', () => {
  const text = EMPTY_STATE.join(' ');
  assert.match(text, /open a website/i);
  assert.match(text, /History/);
  assert.match(text, /never stores what you type/);
});

test('text is short and has no em dashes', () => {
  for (const line of all) {
    assert.ok(line.length < 320, line);
    assert.equal(line.includes('—'), false, line);
  }
});
