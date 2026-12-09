import { el } from '../shared/widgets.js';
import { cleanLabel, LIMITS, looksLikeValue } from '../storage/validate.js';
import { interactionStatus } from '../shared/categories.js';

// Only confirmed ledger labels and the built-in vocabulary are available to the editor.
export function fieldNames(builtins, records) {
  const names = new Map();
  function add(raw) {
    const name = cleanLabel(raw);
    const key = name.toLowerCase();
    if (name && name.length <= LIMITS.maxCheckboxLabel && !looksLikeValue(name) && !names.has(key)) names.set(key, name);
  }
  builtins.forEach(add);
  for (const record of records) {
    record.categories?.forEach(add);
    record.checkboxInteractions?.forEach(item => add(item.label));
    record.consentChoices?.forEach(item => add(item.type));
  }
  return [...names.values()];
}

export function fieldRow(field, { names, edit, highlight }) {
  const key = field.key;
  const maxLength = field.checkbox ? LIMITS.maxCheckboxLabel : LIMITS.maxLabel;
  const check = field.checkbox ? null : el('input', { type: 'checkbox', id: 'field-' + key });
  const interaction = field.checkbox ? el('span', { class: 'tag' }) : null;
  const label = check ? el('label', { for: check.id }) : el('span');
  const pencil = el('button', { type: 'button', class: 'rename', text: '✎' });
  const line = el('div', { class: 'field-line' }, check, label, pencil, interaction);
  const row = el('div', { class: 'field-row' }, line);
  let editor, input, list, source, pending;
  let displayName = '', original = field.label;
  let active = -1;
  if (check) check.onchange = () => edit(key, { selected: check.checked }).catch(() => {});

  function close(focusPencil) {
    const old = editor;
    editor = input = list = source = null;
    old?.remove();
    line.hidden = false;
    if (focusPencil) pencil.focus();
  }

  function save(focusPencil = false) {
    if (pending) return pending;
    if (!input) return Promise.resolve(true);
    const name = cleanLabel(input.value);
    input.setCustomValidity(!name || looksLikeValue(name) ? 'Enter a field name without personal details.' : '');
    if (!input.reportValidity()) return Promise.resolve(false);
    const canonical = names().find(item => item.toLowerCase() === name.toLowerCase()) || name;
    if (canonical === displayName) {
      close(focusPencil);
      return Promise.resolve(true);
    }
    input.readOnly = true;
    pending = edit(key, { name: canonical }).then(() => {
      setName(canonical);
      close(focusPencil && row.contains(document.activeElement));
      return true;
    }).catch(() => {
      input.readOnly = false;
      return false;
    }).finally(() => { pending = null; });
    return pending;
  }

  function selectOption(index) {
    input.value = list.children[index].textContent;
    save(true);
  }

  function suggest() {
    active = -1;
    input.removeAttribute('aria-activedescendant');
    input.setCustomValidity('');
    const query = cleanLabel(input.value).toLowerCase();
    const matches = names().filter(name => name.length <= maxLength && name.toLowerCase().includes(query)).slice(0, 8);
    list.replaceChildren(...matches.map((name, i) => {
      const option = el('li', { id: list.id + '-' + i, role: 'option', text: name, 'aria-selected': 'false' });
      option.onmousedown = event => event.preventDefault();
      option.onclick = () => selectOption(i);
      return option;
    }));
    list.hidden = !matches.length;
    input.setAttribute('aria-expanded', String(Boolean(matches.length)));
  }

  function onKey(event) {
    if (event.isComposing || input.readOnly) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0) selectOption(active);
      else save(true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) suggest();
      const options = [...list.children];
      if (!options.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 ? (step > 0 ? 0 : options.length - 1) : (active + step + options.length) % options.length;
      options.forEach((option, index) => option.setAttribute('aria-selected', String(index === active)));
      input.setAttribute('aria-activedescendant', options[active].id);
      options[active].scrollIntoView({ block: 'nearest' });
    }
  }

  pencil.onclick = () => {
    list = el('ul', { id: 'names-' + key, class: 'name-options', role: 'listbox', 'aria-label': 'Suggested names', hidden: true });
    input = el('input', { type: 'text', role: 'combobox', 'aria-label': 'Rename ' + displayName,
      'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': list.id,
      autocomplete: 'off', maxlength: maxLength, required: true });
    input.value = displayName;
    active = -1;
    source = el('small', { class: 'hint', text: 'Website label: ' + original });
    editor = el('div', { class: 'field-editor' }, input, list, source);
    line.hidden = true;
    row.append(editor);
    input.oninput = suggest;
    input.onkeydown = onKey;
    input.onblur = () => { if (input) save(); };
    input.focus();
    input.select();
    highlight(key);
  };

  function setName(name) {
    displayName = name;
    label.textContent = name;
    pencil.title = 'Rename ' + name;
    pencil.setAttribute('aria-label', pencil.title);
  }

  function update(current, override) {
    original = current.label;
    setName(override.name || current.category || original);
    if (source) source.textContent = 'Website label: ' + original;
    if (check) check.checked = override.selected ?? current.selected;
    if (interaction) interaction.textContent = interactionStatus(current.toggled);
  }
  return { row, checkbox: field.checkbox, update, save };
}
