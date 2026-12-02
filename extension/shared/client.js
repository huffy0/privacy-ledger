import { el } from './widgets.js';

async function message(type, args = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...args });
  if (!result?.ok) throw Error(result?.error || 'Privacy Ledger could not complete this action.');
  return result.value;
}
export function passwordPrompt(title) {
  return new Promise(resolve => {
    const dialog = el('dialog');
    const input = el('input', { type: 'password', autocomplete: 'current-password', required: true });
    const cancel = el('button', { type: 'button', class: 'btn secondary', text: 'Cancel' });
    const form = el('form', {class:'vault-form'}, el('h2', { text: title }), el('label', {}, 'Ledger password', input),
      el('div', { class: 'actions' }, el('button', { class: 'btn', text: 'Continue' }), cancel));
    function done(value) { input.value = ''; dialog.close(); dialog.remove(); resolve(value); }
    form.onsubmit = event => { event.preventDefault(); done(input.value); };
    cancel.onclick = () => done(null);
    dialog.oncancel = event => { event.preventDefault(); done(null); };
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  });
}
export async function request(type, args = {}) {
  if (['confirm', 'addRecord', 'updateRecord'].includes(type) || (type === 'saveDocumentCopy' && args.kind === 'record')) {
    const state = await message('state');
    if (state.settings.passwordToSave) {
      const password = await passwordPrompt('Confirm this save');
      if (password === null) throw Error('Save canceled.');
      return message(type, { ...args, password });
    }
  }
  return message(type, args);
}
export const listRecords = () => request('listRecords');
export const exportRecords = () => request('exportRecords');
export const readPending = () => request('readPending');
export const getDraft = id => request('getDraft', { id });
