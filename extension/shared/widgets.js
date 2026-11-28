import { CATEGORIES, CONSENT_TYPES, CONSENT_CHOICES } from './categories.js';
import { cleanLabel, looksLikeValue, LIMITS } from '../storage/validate.js';

export function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === false || val == null) continue;
    if (key === 'class') node.className = val;
    else if (key === 'text') node.textContent = val;
    else node.setAttribute(key, val === true ? '' : val);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

// create a form for recording a data request, with the given initial values
export function createRecordForm({ categories = [], consentChoices = [], note = '', suggestions = new Map() } = {}) {
  const wanted = new Set(categories.map((c) => c.toLowerCase()));
  const boxes = new Map();
  const grid = el('div', { class: 'chips' });
  const message = el('p', { class: 'form-msg', role: 'alert' });

  function addBox(label, checked) {
    const key = label.toLowerCase();
    if (boxes.has(key)) {
      const existing = boxes.get(key);
      existing.checked = existing.checked || checked;
      return existing;
    }
    const input = el('input', { type: 'checkbox' });
    input.checked = checked;
    input.dataset.label = label;
    let tag = null;
    if (suggestions.has(key)) {
      const evidence = suggestions.get(key);
      tag = el('small', { class: 'tag', text: evidence ? `Suggested (${evidence})` : 'Suggested' });
    }
    grid.append(el('label', { class: 'chk' }, input, el('span', { text: label }), tag));
    boxes.set(key, input);
    return input;
  }

  for (const label of CATEGORIES) addBox(label, wanted.has(label.toLowerCase()));
  for (const label of categories) addBox(label, true);

  const customInput = el('input', {
    type: 'text',
    maxlength: LIMITS.maxLabel,
    placeholder: 'Another category',
    'aria-label': 'Add another category',
  });
  function addCustom() {
    const label = cleanLabel(customInput.value);
    if (!label) return;
    if (looksLikeValue(label)) {
      message.textContent = 'That looks like personal data. Type a category name instead, for example "Loyalty number".';
      return;
    }
    message.textContent = '';
    addBox(label, true).checked = true;
    customInput.value = '';
    customInput.focus();
  }
  customInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCustom();
    }
  });
  const addButton = el('button', { type: 'button', class: 'btn secondary small', text: 'Add' });
  addButton.addEventListener('click', addCustom);

  const categoryBox = el(
    'fieldset',
    {},
    el('legend', { text: 'Information you shared' }),
    el('p', { class: 'hint', text: 'Tick the kinds of information you gave. Never type the information itself.' }),
    grid,
    el('div', { class: 'add-row' }, customInput, addButton),
  );

  const consentTypes = [...CONSENT_TYPES];
  for (const c of consentChoices) {
    if (!consentTypes.some((t) => t.toLowerCase() === c.type.toLowerCase())) consentTypes.push(c.type);
  }
  const selects = new Map();
  const rows = consentTypes.map((type) => {
    const select = el('select', {}, el('option', { value: '', text: 'Not recorded' }), CONSENT_CHOICES.map((c) => el('option', { value: c, text: c })));
    const existing = consentChoices.find((c) => c.type.toLowerCase() === type.toLowerCase());
    if (existing) select.value = existing.choice;
    selects.set(type, select);
    return el('label', { class: 'row' }, el('span', { text: type }), select);
  });
  const consentBox = el('fieldset', {}, el('legend', { text: 'Choices you made' }), rows);

  const noteInput = el('textarea', { rows: 2, maxlength: LIMITS.maxNote });
  noteInput.value = note;
  const noteLabel = el(
    'label',
    { class: 'note-label' },
    el('span', { text: 'Note (optional)' }),
    noteInput,
    el('small', { class: 'hint', text: 'Do not type personal details here.' }),
  );

  const root = el('div', { class: 'record-form' }, categoryBox, consentBox, noteLabel, message);

  return {
    root,
    showMessage(text) {
      message.textContent = text;
    },
    getDraft() {
      return {
        categories: [...boxes.values()].filter((b) => b.checked).map((b) => b.dataset.label),
        consentChoices: [...selects].filter(([, s]) => s.value).map(([type, s]) => ({ type, choice: s.value })),
        note: noteInput.value,
      };
    },
  };
}
