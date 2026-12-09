import { CONSENT_CHOICES, SOURCES } from '../shared/categories.js';

import { noticeEvidence } from '../shared/notice-data.js';

export const LIMITS = {
  maxCategories: 40,
  maxConsents: 20,
  maxLabel: 40,
  maxCheckboxLabel: 160,
  maxNote: 200,
  maxDomain: 253,
};

const EMAIL_LIKE = /\S+@\S+/;
const LONG_NUMBER = /(?:\d[ -]?){9,}/; // phone, card, SIN style numbers

export function cleanLabel(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// returns true if the text looks like a value (email or long number) rather than a category label
export function looksLikeValue(text) {
  return EMAIL_LIKE.test(text) || LONG_NUMBER.test(text);
}

function checkLabel(text, what, errors, maxLength = LIMITS.maxLabel) {
  if (!text) {
    errors.push(`${what} cannot be empty.`);
    return false;
  }
  if (text.length > maxLength) {
    errors.push(`${what} is too long (max ${maxLength} characters).`);
    return false;
  }
  if (looksLikeValue(text)) {
    errors.push(`${what} looks like personal data. Record the category, not the value.`);
    return false;
  }
  return true;
}

export function validateDraft(input) {
  const draft = input ?? {};
  const errors = [];

  const domain = cleanLabel(draft.domain).toLowerCase();
  if (!domain || domain.length > LIMITS.maxDomain || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(domain)) {
    errors.push('Website domain is missing or not valid.');
  }

  const categories = [];
  const seen = new Set();
  for (const raw of Array.isArray(draft.categories) ? draft.categories : []) {
    const label = cleanLabel(raw);
    if (!checkLabel(label, 'A category', errors)) continue;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      categories.push(label);
    }
  }
  if (draft.source !== 'detected-confirmed' && categories.length > LIMITS.maxCategories) {
    errors.push(`Too many categories (max ${LIMITS.maxCategories}).`);
  }

  const byType = new Map();
  for (const item of Array.isArray(draft.consentChoices) ? draft.consentChoices : []) {
    const type = cleanLabel(item?.type);
    const choice = cleanLabel(item?.choice);
    if (!checkLabel(type, 'A consent type', errors)) continue;
    if (!CONSENT_CHOICES.includes(choice)) {
      errors.push('A consent choice is not one of the allowed options.');
      continue;
    }
    byType.set(type.toLowerCase(), { type, choice });
  }
  const consentChoices = [...byType.values()];
  if (draft.source !== 'detected-confirmed' && consentChoices.length > LIMITS.maxConsents) {
    errors.push(`Too many consent choices (max ${LIMITS.maxConsents}).`);
  }

  const note = cleanLabel(draft.note);
  if (note.length > LIMITS.maxNote) {
    errors.push(`Note is too long (max ${LIMITS.maxNote} characters).`);
  } else if (looksLikeValue(note)) {
    errors.push('Note looks like personal data. Describe it without typing the value.');
  }

  const checkboxInteractions = [];
  if (draft.source === 'detected-confirmed' && Array.isArray(draft.checkboxInteractions)) {
    for (const item of draft.checkboxInteractions) {
      const label = cleanLabel(item?.label);
      if (!checkLabel(label, 'A checkbox label', errors, LIMITS.maxCheckboxLabel)) continue;
      if (item.toggled !== null && typeof item.toggled !== 'boolean') {
        errors.push('Checkbox interaction status is invalid.');
        continue;
      }
      checkboxInteractions.push({ label, toggled: item.toggled });
    }
  }
  const evidence = draft.source === 'detected-confirmed' ? noticeEvidence(draft.evidence, true) : null;
  if (!categories.length && !consentChoices.length && !checkboxInteractions.length && !evidence) {
    errors.push('Pick at least one category or consent choice.');
  }

  const source = draft.source ?? 'manual';
  if (!SOURCES.includes(source)) {
    errors.push('Record source is not valid.');
  } else if (source === 'detected-confirmed' && draft.confirmedByUser !== true) {
    errors.push('Detected records must be confirmed by the user before saving.');
  }

  const value = { domain, categories, consentChoices, source, note };
  if (evidence) value.evidence = evidence;
  if (checkboxInteractions.length) value.checkboxInteractions = checkboxInteractions;
  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    value,
  };
}