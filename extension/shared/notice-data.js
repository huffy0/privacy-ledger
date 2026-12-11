// Persist only receipt fields. A website cannot attach arbitrary payloads to a capture.
export function documentUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) return '';
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
    if ([...u.searchParams.keys()].some(key => /token|password|signature|session|email|authorization|api[_-]?key/i.test(key))) return '';
    return u.href;
  } catch { return ''; }
}
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const short = (value, limit) => typeof value === 'string' ? value.trim().slice(0,limit) : '';
export function documentKey(doc) {
  return doc.url || (doc.inline?.text ? JSON.stringify([doc.title, doc.inline.text, doc.inline.partial === true]) : '');
}

function validTakeaways(value) {
  return Array.isArray(value) && value.length >= 1 && value.length <= 3 &&
    value.every(line => typeof line === 'string' && line.trim() && line.length <= 1200);
}
export function cleanCopy(copy) {
  const savedAt = timestamp(copy?.savedAt);
  if (!savedAt) return null;
  if (copy.format === 'pdf' && typeof copy.data === 'string' && copy.data.length <= 1400000 &&
    copy.data.startsWith('JVBERi0') && /^[A-Za-z0-9+/]+=*$/.test(copy.data)) {
    return { format: 'pdf', data: copy.data, savedAt };
  }
  if (copy.format !== 'text' || typeof copy.text !== 'string' || copy.text.length > 300000 || !copy.text.trim()) return null;
  return { format:'text', text:copy.text, savedAt, ...(copy.partial === true && { partial: true }) };
}
export function noticeEvidence(raw, includeCopies = false) {
  if (!raw || !Array.isArray(raw.notices) || !timestamp(raw.observedAt)) return null;
  const notices = [];
  for (const item of raw.notices) {
    const wording = short(item?.wording, 8000);
    if (!wording) continue;
    const documents = [];
    for (const d of Array.isArray(item.documents) ? item.documents : []) {
      const title = short(d?.title, 500);
      if (!title) continue;
      const doc = { title, url: documentUrl(d.url) };
      if (typeof d.inline?.text === 'string' && d.inline.text.trim()) {
        doc.inline = { text: d.inline.text.slice(0,80000), partial: d.inline.partial === true || d.inline.text.length > 80000 };
      }
      if (includeCopies && d.copy) {
        const copy = cleanCopy(d.copy);
        if (copy) {
          // Preserve summaries already attached to older receipts when saving edits.
          if (validTakeaways(d.copy.takeaways)) copy.takeaways = [...d.copy.takeaways];
          doc.copy = copy;
        }
      }
      documents.push(doc);
    }
    const notice = { wording, documents };
    if (item.wording.length > 8000 || item.wordingPartial === true) notice.wordingPartial = true;
    if (item.choice && typeof item.choice.checked === 'boolean') {
      notice.choice = { initial: typeof item.choice.initial === 'boolean' ? item.choice.initial : null,
        checked: item.choice.checked, toggled: item.choice.toggled === true };
      notice.requirement = ['native','aria','label','optional'].includes(item.requirement) ? item.requirement : 'unclear';
    }
    notices.push(notice);
  }
  return notices.length ? { observedAt: timestamp(raw.observedAt), submittedAt: timestamp(raw.submittedAt), notices } : null;
}

export function attachCopy(evidence, url, copy) {
  let found = false;
  for (const notice of evidence?.notices || []) {
    for (const doc of notice.documents) if (url && documentKey(doc) === url) { doc.copy = copy; found = true; }
  }
  return found;
}
