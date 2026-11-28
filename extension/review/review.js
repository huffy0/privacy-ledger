// Review screen for Level 2. The detector only produces candidates
// Nothing reaches storage until the user presses "Confirm and save"

import { addRecord, ValidationError } from '../storage/storage.js';
import { cleanLabel, looksLikeValue, LIMITS } from '../storage/validate.js';
import { createRecordForm, el } from '../shared/widgets.js';

// run the detector in the page and return its output, the detector is sandboxed and cannot access storage or the extension's background page
export async function detectCandidates(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['detector/detector.js'] });
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => globalThis.__privacyLedgerDetect?.() ?? null,
  });
  const out = injection?.result;
  if (!out || !Array.isArray(out.candidates)) return { formsFound: 0, candidates: [] };
  return out;
}

// sanitize the detector output, removing duplicates and invalid labels
function sanitize(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const category = cleanLabel(item?.category);
    const evidence = cleanLabel(item?.evidence).slice(0, 30);
    if (!category || category.length > LIMITS.maxLabel || looksLikeValue(category)) continue;
    const key = category.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ category, evidence });
  }
  return out;
}

export function renderReview({ container, domain, detection, onDone }) {
  const candidates = sanitize(detection?.candidates);
  const formsFound = Number.isFinite(detection?.formsFound) ? detection.formsFound : 0;
  const suggestions = new Map(candidates.map((c) => [c.category.toLowerCase(), c.evidence]));
  const form = createRecordForm({ categories: candidates.map((c) => c.category), suggestions });

  const summary = candidates.length
    ? `Found ${candidates.length} suggested categor${candidates.length === 1 ? 'y' : 'ies'} in ${formsFound} form${formsFound === 1 ? '' : 's'}. Untick any that are wrong and tick any that are missing.`
    : 'No categories were detected on this page. You can still tick what you shared below.';

  const confirm = el('button', { type: 'button', class: 'btn', text: 'Confirm and save' });
  const cancel = el('button', { type: 'button', class: 'btn secondary', text: 'Cancel' });

  confirm.addEventListener('click', async () => {
    try {
      await addRecord({ domain, source: 'detected-confirmed', confirmedByUser: true, ...form.getDraft() });
      onDone(true);
    } catch (err) {
      if (err instanceof ValidationError) form.showMessage(err.errors.join(' '));
      else form.showMessage('Could not save. Please try again.');
    }
  });
  cancel.addEventListener('click', () => onDone(false));

  container.replaceChildren(
    el('h2', { text: 'Review suggestions' }),
    el('p', { class: 'callout', text: 'Nothing is saved until you press Confirm and save. Suggestions come from field labels and types, never from what you typed.' }),
    el('p', { text: summary }),
    form.root,
    el('div', { class: 'actions' }, confirm, cancel),
  );
}