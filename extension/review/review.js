import { revisitSection } from '../shared/calendar.js';
import { noticeSection } from '../shared/notice-view.js';
import { CATEGORIES, CONSENT_TYPES } from '../shared/categories.js';
import { request, readPending, getDraft, listRecords } from '../shared/client.js';
import { el } from '../shared/widgets.js';
import { fieldNames, fieldRow } from './field-row.js';

export function draftTitle(draft) {
  const first = draft.fields[0]?.label;
  return [draft.domain, first, new Date(draft.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})]
    .filter(Boolean).join(' · ');
}

export async function renderDraftList(container) {
  const drafts = Object.values(await readPending()).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
  container.replaceChildren();
  if (!drafts.length) return;
  container.append(el('h2', { text: 'Unfinished forms (' + drafts.length + ')' }));
  for (const draft of drafts) {
    const open = el('button', { class: 'btn secondary', text: draftTitle(draft) });
    open.onclick = () => request('openReview', { id: draft.id }).catch(err => { open.textContent = err.message; });
    container.append(el('p', {}, open));
  }
}

export function renderReview(container, draft, onDone) {
  const id = draft.id;
  const rows = new Map();
  const builtins = [...CATEGORIES, ...CONSENT_TYPES];
  let vocabulary = builtins;
  const information = el('fieldset', {}, el('legend', { text: 'Information you shared' }));
  const choices = el('fieldset', {}, el('legend', { text: 'Checkboxes on this form' }));
  const notices = el('div');
  let shownEvidence, currentDraft = draft;
  const reminder = revisitSection(() => ({
    domain: currentDraft.domain,
    evidence: currentDraft.evidence,
    categories: currentDraft.fields.filter(field => !field.checkbox && (currentDraft.edits[field.key]?.selected ?? field.selected))
      .map(field => currentDraft.edits[field.key]?.name || field.category || field.label)
  }));
  const status = el('p', { class: 'form-msg', role: 'status' });
  const confirm = el('button', { class: 'btn', text: 'Confirm and save' });
  const discard = el('button', { class: 'btn secondary', text: 'Delete draft' });
  container.replaceChildren(el('h2', { text: 'Review ' + draft.domain }), information, choices, notices, reminder,
    el('div', { class: 'actions' }, confirm, discard), status);

  function edit(key, patch) {
    return request('edit', { id, key, edit: patch }).catch(err => { status.textContent = err.message; throw err; });
  }

  async function highlight(key) {
    try {
      const found = await request('highlight', { id, key });
      status.textContent = found ? '' : 'The original field is unavailable. You can still rename it here.';
    } catch (err) { status.textContent = err.message; }
  }

  function refresh(latest) {
    if (!latest) { stop(); onDone(); return; }
    currentDraft = latest;
    const keys = new Set(latest.fields.map(f => f.key));
    for (const [key, item] of rows) {
      if (!keys.has(key)) { item.row.remove(); rows.delete(key); }
    }
    for (const field of latest.fields) {
      const target = field.checkbox ? choices : information;
      let item = rows.get(field.key);
      if (!item || item.checkbox !== field.checkbox) {
        item?.row.remove();
        item = fieldRow(field, { names: () => vocabulary, edit, highlight });
        rows.set(field.key, item);
        target.append(item.row);
      }
      item.update(field, latest.edits[field.key] || {});
    }
    const signature = JSON.stringify(latest.evidence);
    if (signature !== shownEvidence) {
      const section = noticeSection(latest.evidence, 'draft', id);
      notices.replaceChildren(...(section ? [section] : []));
      shownEvidence = signature;
    }
    choices.hidden = !latest.fields.some(f => f.checkbox);
  }

  let finishing = false;
  function changed(changes, area) {
    if (area === 'local' && changes.records) listRecords().then(records => { vocabulary = fieldNames(builtins, records); }).catch(() => {});
    if (!finishing && area === 'local' && changes.drafts) getDraft(id).then(d => { if (!finishing && container.contains(confirm)) refresh(d); }).catch(() => {});
  }
  function stop() { chrome.storage.onChanged.removeListener(changed); }
  chrome.storage.onChanged.addListener(changed);
  refresh(draft);
  listRecords().then(records => { vocabulary = fieldNames(builtins, records); }).catch(err => { status.textContent = err.message; });
  // Include updates made between opening the editor and registering the listener.
  getDraft(id).then(d => { if (!finishing && container.contains(confirm)) refresh(d); }).catch(() => {});

  async function finish(type) {
    if (finishing) return;
    finishing = true;
    confirm.disabled = discard.disabled = true;
    try {
      if (type === 'confirm') {
        for (const item of rows.values()) {
          if (!await item.save()) {
            finishing = false;
            confirm.disabled = discard.disabled = false;
            return;
          }
        }
      }
      await request(type, { id });
      stop();
      onDone(type);
    } catch (err) {
      finishing = false;
      confirm.disabled = discard.disabled = false;
      status.textContent = err.message;
    }
  }
  confirm.onclick = () => finish('confirm');
  discard.onclick = () => finish('discard');
  return stop;
}
