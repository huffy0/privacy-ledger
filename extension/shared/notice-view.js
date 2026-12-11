import { deletionTitle, findDeletionGuidance } from '../policy/deletion.js';
import { deletionResult } from './deletion-view.js';
import { el } from './widgets.js';
import { request } from './client.js';
import { documentKey, documentUrl } from './notice-data.js';
import { documentText, fetchCopy } from './document-copy.js';

const requirements = { native:'Required by the form', aria:'Marked required for assistive technology',
  label:'Labeled required', optional:'Labeled optional', unclear:'Requirement unclear' };
const date = iso => new Date(iso).toLocaleString();
// Each distinct receipt document shares one download, text extraction and guidance row.
function receiptSource(doc) {
  const url = documentUrl(doc.url);
  let copy = doc.copy || (doc.inline && { format: 'text', ...doc.inline });
  let loading, text, needsAccess = false;
  const label = doc.title + (copy?.partial ? ' (captured excerpt)' : '');
  const title = url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: label }) : label;
  const row = el('div', { class: 'deletion-source' }, el('h3', {}, title));
  const result = el('div', { role: 'status' });
  const check = el('button', { class: 'btn secondary small', type: 'button', text: 'Check linked document' });
  row.append(result, check);

  async function analyze() {
    check.hidden = true;
    result.textContent = 'Checking document…';
    try {
      result.replaceChildren(deletionResult(findDeletionGuidance(await readText())));
    } catch (err) {
      result.textContent = 'Could not check this document. ' + err.message;
      check.textContent = needsAccess ? 'Allow site access and retry' : 'Retry check';
      check.hidden = false;
    }
  }

  async function retrieve() {
    if (needsAccess) {
      const host = new URL(url);
      const allowed = await chrome.permissions.request({ origins: [host.protocol + '//' + host.hostname + '/*'] });
      if (!allowed) throw Error('Site access was declined.');
    }
    try { copy = await fetchCopy(url); }
    catch (err) { if (err instanceof TypeError) needsAccess = true; throw err; }
    // Saving a linked copy also makes its text available for deletion guidance.
    if (!check.hidden) void analyze();
    return copy;
  }
  function load() {
    if (copy) return Promise.resolve(copy);
    loading ||= retrieve().finally(() => { loading = null; });
    return loading;
  }
  function readText() {
    text ||= load().then(documentText).catch(err => { text = null; throw err; });
    return text;
  }
  check.onclick = analyze;
  if (copy) void analyze();
  else if (url) result.textContent = 'Not checked yet.';
  else {
    check.hidden = true;
    result.textContent = 'No readable text or link was captured.';
  }
  return { row, load };
}

function documentItem(doc, kind, id, observedAt, source) {
  const node = el('div', {class:'notice-doc'});
  const url = documentUrl(doc.url);
  node.append(url ? el('a', {href:url, target:'_blank', rel:'noopener noreferrer', text:doc.title}) : el('strong',{text:doc.title}));
  if (doc.inline || doc.copy) {
    const copy = doc.copy || doc.inline;
    const caption = doc.copy ? 'Copy saved ' + date(doc.copy.savedAt) :
      (copy.partial ? 'Inline excerpt captured ' : 'Inline text captured ') + date(observedAt);
    if (copy.format === 'pdf') {
      const download = el('button',{type:'button',class:'btn secondary small',text:'Download saved PDF'});
      download.onclick = () => {
        const bytes = Uint8Array.from(atob(copy.data), c => c.charCodeAt(0));
        const blobUrl = URL.createObjectURL(new Blob([bytes], {type:'application/pdf'}));
        el('a',{href:blobUrl, download:'ledger-document.pdf'}).click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      };
      node.append(el('p',{class:'hint',text:caption}), download);
    } else {
      node.append(el('details',{},el('summary',{text:caption}),el('pre',{class:'notice-copy',text:copy.text})));
    }
  }
  if (!documentKey(doc)) { node.append(el('p',{class:'hint',text:'Document link unavailable.'})); return node; }
  if (doc.copy) return node;
  const status = el('span', { class: 'hint', role: 'status' });
  const save = el('button', { type: 'button', class: 'btn secondary small', text: 'Save document copy' });
  save.onclick = async () => {
    save.disabled = true;
    status.textContent = 'Saving…';
    try {
      const copy = await source.load();
      const savedAt = await request('saveDocumentCopy', { kind, id, url: documentKey(doc), copy });
      node.replaceWith(documentItem({ ...doc, copy: { ...copy, savedAt } }, kind, id, observedAt, source));
    } catch (err) { status.textContent = err.message; }
    finally { save.disabled = false; }
  };
  node.append(el('div', { class: 'actions' }, status, save));
  return node;
}

export function noticeSection(evidence, kind, id) {
  if (!evidence?.notices?.length) return null;
  const submitted = Boolean(evidence.submittedAt);
  const captured = evidence.submittedAt || evidence.observedAt;
  const section = el('fieldset', { class:'notice-section' }, el('legend', { text:'Terms and notices' }),
    el('div', { class:'notice-meta' },
      el('span', { text: submitted ? 'Form submission observed' : 'Submission not observed' }),
      el('time', { datetime:captured, text:'Captured ' + date(captured) })));
  if (kind === 'draft' && !submitted) {
    section.append(el('p',{class:'hint notice-help',text:'Submit the website form before confirming this draft to capture its submission state.'}));
  }
  const deletion = el('fieldset', { class: 'deletion-guide' }, el('legend', { text: deletionTitle }));
  const documents = new Map();
  const keyFor = doc => documentKey(doc) || doc.title;
  for (const notice of evidence.notices) {
    for (const doc of notice.documents) {
      const key = keyFor(doc);
      const prior = documents.get(key);
      if (!prior || doc.copy || (!prior.copy && doc.inline)) documents.set(key, doc);
    }
  }
  const sources = new Map();
  for (const [key, doc] of documents) {
    const source = receiptSource(doc);
    sources.set(key, source);
    deletion.append(source.row);
  }
  const checkedWording = new Set();
  for (const n of evidence.notices) {
    const item = el('article', {}, el('h3',{class:'notice-topic',text:n.wording}));
    if (n.wordingPartial) item.append(el('small',{text:'Form wording excerpt'}));
    if (n.choice) {
      const c = n.choice;
      const initial = c.initial === null ? 'Initial state unknown' : (c.initial ? 'Checked' : 'Unchecked') + ' when first observed';
      const final = (c.checked ? 'Checked' : 'Unchecked') + (submitted ? ' at observed submission' : ' when last observed');
      item.append(el('p', {class:'notice-result', text:final}),
        el('p', {class:'hint', text:requirements[n.requirement] + ' · ' + initial}));
    } else item.append(el('p',{class:'hint',text:'Notice displayed · No associated checkbox observed'}));
    for (const doc of n.documents) item.append(documentItem(doc,kind,id,evidence.observedAt,sources.get(keyFor(doc))));
    if (!n.documents.length && !checkedWording.has(n.wording)) {
      checkedWording.add(n.wording);
      const guide = findDeletionGuidance(n.wording);
      if (guide.status !== 'missing') {
        deletion.append(el('div', { class: 'deletion-source' },
          el('h3', { text: 'Form notice' }), deletionResult(guide)));
      }
    }
    section.append(item);
  }
  if (!deletion.querySelector('.deletion-source')) deletion.append(el('p', { class: 'hint', text: 'No policy document was captured with these notices.' }));
  const sections = document.createDocumentFragment();
  sections.append(section, deletion);
  return sections;
}
