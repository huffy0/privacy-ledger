import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchCopy } from '../extension/shared/document-copy.js';

const page = `<!doctype html><title>Site</title><body onload="return">
  <nav>Menu</nav><main><h1>Terms</h1><section id="your choices">
  <p onclick="return">Read &amp; review.</p><p>Your choices.</p></section>
  <img src="/logo.png"><iframe src="/widget"></iframe>
  <form>Private fields</form><span hidden id="private">Private text</span></main>`;

test('HTML copies contain only notice text and can select a visible linked section', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response(page, { headers: { 'Content-Type': 'text/html' } })));
  const url = 'https://example.test/terms';
  assert.deepEqual(await fetchCopy(url), { format: 'text', text: 'Terms\nRead & review.\nYour choices.' });
  assert.deepEqual(await fetchCopy(url + '#your%20choices'), { format: 'text', text: 'Read & review.\nYour choices.' });
  await assert.rejects(fetchCopy(url + '#private'), /linked section was unavailable/);
  assert.equal(fetch.mock.callCount(), 3);
});

test('a notice without a main or article element copies the visible body text', async t => {
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(new Response(
    '<title>Browser title</title><p>We keep receipts.<br>You can request a copy.</p>',
    { headers: { 'Content-Type': 'text/html' } })));
  assert.equal((await fetchCopy('https://example.test/notice')).text, 'We keep receipts.\nYou can request a copy.');
});
