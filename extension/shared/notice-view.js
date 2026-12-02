import { el } from './widgets.js';
import { request } from './client.js';
import { documentUrl } from './notice-data.js';
import { fetchCopy } from './document-copy.js';

const requirements = { native:'Required by the form', aria:'Marked required for assistive technology',
  label:'Labeled required', optional:'Labeled optional', unclear:'Requirement unclear' };
const date = iso => new Date(iso).toLocaleString();
function documentItem(doc, kind, id, observedAt) {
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
    return node;
  }
  if (!url) { node.append(el('p',{class:'hint',text:'Document link unavailable.'})); return node; }
  const status = el('span',{class:'hint',role:'status',text:'Link only'});
  const save = el('button',{type:'button',class:'btn secondary small',text:'Save document copy'});
  let needsAccess = false;
  save.onclick = async () => {
    save.disabled = true;
    try {
      if (needsAccess) {
        const u = new URL(url);
        const allowed = await chrome.permissions.request({ origins:[u.protocol+'//'+u.hostname+'/*'] });
        if (!allowed) throw Error('Site access was declined.');
      }
      let copy;
      try { copy = await fetchCopy(url); }
      catch (err) {
        if (err instanceof TypeError && !needsAccess) {
          needsAccess = true;
          save.textContent = 'Allow site access and retry';
        }
        throw err;
      }
      const savedAt = await request('saveDocumentCopy',{kind,id,url,copy});
      node.replaceWith(documentItem({...doc,copy:{...copy,savedAt}},kind,id,observedAt));
    } catch (err) { status.textContent = 'Link only. ' + err.message; }
    finally { save.disabled = false; }
  };
  node.append(el('div',{class:'actions'},status,save));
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
    for (const doc of n.documents) item.append(documentItem(doc,kind,id,evidence.observedAt));
    section.append(item);
  }
  return section;
}
