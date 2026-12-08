import { revisitSection } from '../shared/calendar.js';
import { noticeSection } from '../shared/notice-view.js';

import { listRecords, exportRecords, request } from '../shared/client.js';
import { interactionStatus } from '../shared/categories.js';
import { renderDraftList } from '../review/review.js';
import { createRecordForm, el } from '../shared/widgets.js';

const listEl = document.getElementById('list');
const summaryEl = document.getElementById('summary');
const searchEl = document.getElementById('search');
const exportBtn = document.getElementById('export');
const deleteAllBtn = document.getElementById('delete-all');
const statusEl = document.getElementById('status');

const state = { query: '', editingId: null, deletingId: null, confirmAll: false };
const SOURCE_LABEL = { manual: 'Entered by you', 'detected-confirmed': 'Suggested, confirmed by you' };


const say = (text) => {
  statusEl.textContent = text;
};
const fmt = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function button(text, cls, onClick, label) {
  const b = el('button', { type: 'button', class: cls, text, 'aria-label': label });
  b.addEventListener('click', onClick);
  return b;
}

// returns true if the record matches the query string
function matches(rec, q) {
  if (!q) return true;
  const interactionText = (rec.checkboxInteractions || []).flatMap(c => [c.label, interactionStatus(c.toggled)]);
  const hay = [...interactionText, rec.domain, rec.note, ...rec.categories, ...rec.consentChoices.flatMap((c) => [c.type, c.choice])].join(' ').toLowerCase();
  return hay.includes(q);
}

function interactionList(rec) {
  if (!rec.checkboxInteractions?.length) return null;
  return el('fieldset', {}, el('legend', { text: 'Checkboxes on this form' }),
    el('ul', { class: 'history-checks' }, rec.checkboxInteractions.map(c =>
      el('li', {}, el('span', {text:c.label}), el('small', {class:'tag', text:interactionStatus(c.toggled)})))));
}

function recordCard(rec) {
  if (state.editingId === rec.id) return editCard(rec);

  const edited = fmt(rec.updatedAt) !== fmt(rec.createdAt) ? `, edited ${fmt(rec.updatedAt)}` : '';
  const name = `${rec.domain}, ${fmt(rec.createdAt)}`;
  const actions =
    state.deletingId === rec.id
      ? el(
          'div',
          { class: 'actions' },
          el('span', { text: 'Delete this record?' }),
          button('Delete', 'btn danger', async () => {
            await request('deleteRecord', { id: rec.id });
            state.deletingId = null;
            say('Record deleted.');
            await render();
          }, `Confirm delete record for ${name}`),
          button('Keep', 'btn secondary', () => {
            state.deletingId = null;
            render();
          }),
        )
      : el(
          'div',
          { class: 'actions' },
          button('Edit', 'btn secondary small', () => {
            state.editingId = rec.id;
            state.deletingId = null;
            render();
          }, `Edit record for ${name}`),
          button('Delete', 'btn danger-outline small', () => {
            state.deletingId = rec.id;
            render();
          }, `Delete record for ${name}`),
        );

  return el(
    'article',
    { class: 'card' },
    el('p', { class: 'meta', text: `${fmt(rec.createdAt)}${edited} · ${SOURCE_LABEL[rec.source] ?? rec.source}` }),
    rec.categories.length ? el('ul', { class: 'pills', 'aria-label': 'Information shared' }, rec.categories.map((c) => el('li', { text: c }))) : null,
    rec.consentChoices.length ? el('ul', { class: 'consents', 'aria-label': 'Consent choices' }, rec.consentChoices.map((c) => el('li', { text: `${c.type}: ${c.choice}` }))) : null,
    interactionList(rec),
    noticeSection(rec.evidence, 'record', rec.id),
    revisitSection(() => rec),
    rec.note ? el('p', { class: 'note', text: `Note: ${rec.note}` }) : null,
    actions,
  );
}

function editCard(rec) {
  const form = createRecordForm({ categories: rec.categories, consentChoices: rec.consentChoices, note: rec.note });
  const domainInput = el('input', { type: 'text', maxlength: 253 });
  domainInput.value = rec.domain;

  const save = button('Save changes', 'btn', async () => {
    try {
      await request('updateRecord', { id: rec.id, draft: { domain: domainInput.value, ...form.getDraft() } });
      state.editingId = null;
      say('Changes saved.');
      await render();
    } catch (err) {
      form.showMessage(err.message);
    }
  });
  const cancel = button('Cancel', 'btn secondary', () => {
    state.editingId = null;
    render();
  });

  return el(
    'article',
    { class: 'card editing' },
    el('label', { class: 'row' }, el('span', { text: 'Website' }), domainInput),
    form.root,
    interactionList(rec),
    noticeSection(rec.evidence, 'record', rec.id),
    el('div', { class: 'actions' }, save, cancel),
  );
}

function syncToolbar(total) {
  exportBtn.disabled = total === 0;
  deleteAllBtn.disabled = total === 0;
  deleteAllBtn.textContent = state.confirmAll ? 'Delete all confirmed records?' : 'Delete all records';
}

async function render() {
  const all = await listRecords();
  const q = state.query.trim().toLowerCase();
  const shown = all.filter((r) => matches(r, q));

  const groups = new Map();
  for (const rec of shown) {
    if (!groups.has(rec.domain)) groups.set(rec.domain, []);
    groups.get(rec.domain).push(rec);
  }
  const domains = [...groups.keys()].sort();

  syncToolbar(all.length);
  summaryEl.textContent = all.length ? `${plural(shown.length, 'record')} shown across ${plural(domains.length, 'website')}.` : '';

  if (all.length === 0) {
    listEl.replaceChildren(el('p', { class: 'empty', text: 'No records yet. Open Privacy Ledger on a registration page to add one.' }));
    return;
  }
  if (shown.length === 0) {
    listEl.replaceChildren(el('p', { class: 'empty', text: 'No records match your search.' }));
    return;
  }
  listEl.replaceChildren(
    ...domains.map((domain) =>
      el(
        'section',
        { class: 'site' },
        el('h2', {}, domain, el('small', { text: plural(groups.get(domain).length, 'record') })),
        groups.get(domain).map(recordCard),
      ),
    ),
  );
}

searchEl.addEventListener('input', () => {
  state.query = searchEl.value;
  render();
});

exportBtn.addEventListener('click', async () => {
  if (!window.confirm('Export a readable JSON copy? Anyone with the downloaded file can read it without your ledger password.')) return;
  const blob = new Blob([await exportRecords()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: 'privacy-ledger-export.json' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say('Exported to your downloads folder.');
});

deleteAllBtn.addEventListener('click', async () => {
  if (!state.confirmAll) {
    state.confirmAll = true;
    syncToolbar(1);
    return;
  }
  state.confirmAll = false;
  await request('deleteAll');
  say('All records deleted.');
  await render();
});
deleteAllBtn.addEventListener('blur', () => {
  if (state.confirmAll) {
    state.confirmAll = false;
    deleteAllBtn.textContent = 'Delete all records';
  }
});

// Refresh when the popup saves a record, unless the user is mid-edit.
const pending = document.getElementById('drafts');
renderDraftList(pending);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.drafts) renderDraftList(pending);
  if (changes.records && !state.editingId) render();
});

render();
