import { listRecords, readPending, request } from '../shared/client.js';
import { createRecordForm, el } from '../shared/widgets.js';
import { renderReview, draftTitle } from '../review/review.js';
import { renderPolicy } from '../policy/policy-view.js';
import { EMPTY_STATE } from '../shared/intro-text.js';

const site = document.getElementById('site');
const view = document.getElementById('view');
const status = document.getElementById('status');
let stopReview;

function action(text, run, primary = false) {
  const button = el('button', { type: 'button', class: primary ? 'btn' : 'btn secondary', text });
  button.onclick = async () => {
    button.disabled = true;
    try { await run(); } catch (err) { status.textContent = err.message; }
    finally { button.disabled = false; }
  };
  return button;
}

async function main() {
  stopReview?.();
  const tab = await chrome.tabs.get(Number(location.hash.slice(1))).catch(() => null);
  if (!/^https?:\/\//.test(tab?.url || '')) {
    view.replaceChildren();
    status.textContent = '';
    site.replaceChildren(...EMPTY_STATE.map(text => el('p', { text })));
    return;
  }
  const domain = new URL(tab.url).hostname.replace(/^www\./, '');
  const count = (await listRecords()).filter(r => r.domain === domain).length;
  site.textContent = domain + ' · ' + count + ' saved';
  const pending = Object.values(await readPending()).filter(draft => draft.tabId === tab.id);
  const live = (await Promise.all(pending.map(async draft => {
    const here = await Promise.race([
      chrome.tabs.sendMessage(tab.id, { type: 'present', form: draft.form },
        { documentId: draft.documentId }).catch(() => false),
      new Promise(resolve => setTimeout(() => resolve(false), 350))
    ]);
    return here ? draft : null;
  }))).filter(Boolean).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));

  function review(draft) {
    stopReview?.();
    stopReview = renderReview(view, draft, async type => {
      await main();
      status.textContent = type === 'confirm' ? 'Record saved.' : type === 'discard' ? 'Draft deleted.' : '';
    });
  }
  function manual() {
    stopReview?.();
    const form = createRecordForm();
    view.replaceChildren(el('h2', { text: 'Record what you shared' }), form.root, action('Save record', async () => {
      await request('addRecord', { draft: { domain, source: 'manual', ...form.getDraft() } });
      await main();
      status.textContent = 'Record saved.';
    }, true));
  }
  function summarize() {
    stopReview?.();
    stopReview = undefined;
    return renderPolicy({ container: view, tab, onDone: () => main() });
  }
  async function chooseForm() {
    const frame = { frameId: 0 };
    let forms;
    try { forms = await chrome.tabs.sendMessage(tab.id, { type: 'forms' }, frame); }
    catch { status.textContent = 'Reload this website once to enable form detection.'; return; }
    if (!forms?.length) { status.textContent = 'No available form fields on this page.'; return; }
    async function start(form) {
      const id = await chrome.tabs.sendMessage(tab.id, { type: 'start', form }, frame);
      const draft = (await readPending())[id];
      if (draft) review(draft);
      else status.textContent = 'Could not open this form. Try again.';
    }
    if (forms.length === 1) await start(forms[0].form);
    else {
      stopReview?.();
      view.replaceChildren(el('h2', { text: 'Choose a form' }), ...forms.map((f,i) =>
        action('Form ' + (i+1) + ' · ' + f.label, () => start(f.form))));
    }
  }
  if (live.length) review(live[0]); else manual();
  site.append(el('div', { class: 'actions' },
    ...live.map(d => action(draftTitle(d), () => review(d))),
    action('Suggest from this page', chooseForm), action('Manual record', manual),
    action('Summarize policy (AI)', summarize)));
}

const show = () => main().catch(err => { status.textContent = err.message; });
show();
// The toolbar icon reuses this window and only changes the hash to point at another tab.
window.addEventListener('hashchange', show);
