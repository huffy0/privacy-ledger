import { deletionLabels, deletionTitle } from '../policy/deletion.js';
import { el } from './widgets.js';

export function deletionResult(guide) {
  return el('div', {},
    el('p', { class: 'hint', text: deletionLabels[guide.status] }),
    guide.quotes.map(text => el('blockquote', { text })));
}

export function deletionSection(guide) {
  return el('section', { class: 'deletion-guide' }, el('h3', { text: deletionTitle }), deletionResult(guide));
}
