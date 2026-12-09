import { request, passwordPrompt } from './client.js';
import { el } from './widgets.js';
import { setLocalAI } from '../policy/local-ai.js';
import { FIRST_RUN } from './intro-text.js';

let unlocked = false;
let deadlineTimer;
let leaving = false;
function reload() {
  if (leaving) return;
  leaving = true;
  setLocalAI(false);
  document.body.hidden = true;
  document.body.replaceChildren();
  location.reload();
}
function schedule(deadline) {
  clearTimeout(deadlineTimer);
  if (deadline) deadlineTimer = setTimeout(checkAccess, Math.max(0, deadline - Date.now()) + 5);
}
async function checkAccess() {
  const state = await request('state');
  if (state.unlocked !== unlocked) reload();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.vault && unlocked) {
    setLocalAI(changes.vault.newValue?.settings.localAI);
    document.querySelectorAll('details.takeaways[open]').forEach(panel => { panel.open = false; });
  }
  if (area !== 'session' || !changes.ledgerAccess) return;
  const session = changes.ledgerAccess.newValue;
  if (Boolean(session) !== unlocked) reload();
  else schedule(session?.deadline);
});
window.addEventListener('pageshow', event => { if (event.persisted) reload(); });
window.addEventListener('pagehide', () => { document.body.hidden = true; });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkAccess().catch(reload);
});

function gate(configured) {
  const password = el('input', { type: 'password', required: true, autocomplete: configured ? 'current-password' : 'new-password' });
  const repeat = el('input', { type: 'password', required: true, autocomplete: 'new-password' });
  const submit = el('button', { class: 'btn', text: configured ? 'Unlock' : 'Encrypt ledger' });
  const status = el('p', { role: 'status', class: 'form-msg' });
  const form = el('form', { class: 'vault-form' }, el('h1', { text: configured ? 'Unlock Privacy Ledger' : 'Protect your ledger' }),
    configured ? null : el('div', { class: 'intro' }, ...FIRST_RUN.map(text => el('p', { text }))),
    configured ? null : el('p', { text: 'Create a password to encrypt existing records and enable encrypted drafts. Keep it somewhere safe. A forgotten password cannot be recovered.' }),
    el('label', {}, 'Ledger password', password), configured ? null : el('label', {}, 'Repeat password', repeat), submit, status);
  form.onsubmit = async event => {
    event.preventDefault();
    if (!configured && repeat.value !== password.value) { status.textContent = 'The passwords must match.'; return; }
    submit.disabled = true;
    status.textContent = configured ? 'Unlocking…' : 'Encrypting your ledger…';
    try {
      await request(configured ? 'unlock' : 'setup', { password: password.value });
      reload();
    } catch (err) { status.textContent = err.message; submit.disabled = false; password.focus(); }
  };
  document.body.replaceChildren(form);
  document.body.hidden = false;
  password.focus();
}

function passwordSettings() {
  const dialog = el('dialog', { 'aria-label': 'Change ledger password' });
  const current = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const next = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const repeat = el('input', { type: 'password', autocomplete: 'new-password', required: true });
  const save = el('button', { class: 'btn', text: 'Change password' });
  const cancel = el('button', { type: 'button', class: 'btn secondary', text: 'Cancel' });
  const feedback = el('p', { role: 'status', class: 'form-msg' });
  const form = el('form', { class: 'vault-form' }, el('h2', { text: 'Change ledger password' }),
    el('label', {}, 'Current password', current), el('label', {}, 'New password', next),
    el('label', {}, 'Repeat new password', repeat),
    el('small', { text: 'After the change, unlock your ledger views with your new password.' }),
    el('div', { class: 'actions' }, save, cancel), feedback);
  form.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    if (next.value !== repeat.value) {
      feedback.textContent = 'The new passwords must match.';
      repeat.focus();
      return;
    }
    save.disabled = cancel.disabled = true;
    try {
      await request('changePassword', { currentPassword: current.value, newPassword: next.value });
      reload();
    } catch (err) {
      feedback.textContent = err.message;
      current.focus();
      current.select();
      save.disabled = cancel.disabled = false;
    }
  };
  dialog.oncancel = event => { if (save.disabled) event.preventDefault(); };
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => { form.reset(); dialog.remove(); };
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  current.focus();
}

async function settings() {
  const { settings: current } = await request('state');
  const timer = el('select');
  for (const minutes of [1,5,15,30,0]) timer.append(el('option', { value: minutes,
    text: minutes ? 'After ' + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' of ledger inactivity' : 'When the last ledger view closes' }));
  timer.value = String(current.minutes);
  const requirePassword = el('input', { type: 'checkbox' });
  requirePassword.checked = current.passwordToSave;
  const localAI = el('input', { type: 'checkbox' });
  localAI.checked = current.localAI === true;
  const dialog = el('dialog');
  const close = el('button', { type: 'button', class: 'btn secondary', text: 'Cancel' });
  const change = el('button', { type: 'button', class: 'btn secondary', text: 'Change password' });
  change.onclick = passwordSettings;
  const save = el('button', { class: 'btn', text: 'Save settings' });
  const feedback = el('p', { role: 'status' });
  const form = el('form', { class: 'vault-form' }, el('h2', { text: 'Settings' }),
    el('label', {}, 'Lock Privacy Ledger', timer),
    el('label', {}, requirePassword, ' Require my password each time I save a record'),
    el('small', { text: 'Automatic drafts are encrypted while locked.' }),
    el('label', {}, localAI, ' Enable local AI for document key takeaways'),
    el('small', { text: 'Chrome may download a model on first use. Document text is processed on this device.' }), change,
    el('div', { class: 'actions' }, save, close), feedback);
  form.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    try {
      const password = current.passwordToSave && !requirePassword.checked
        ? await passwordPrompt('Turn off password confirmation') : undefined;
      if (password === null) return;
      await request('settings', { minutes: Number(timer.value), passwordToSave: requirePassword.checked, localAI: localAI.checked, password });
      dialog.close();
    } catch (err) { feedback.textContent = err.message; }
    finally { save.disabled = false; }
  };
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
}

async function start() {
  const state = await request('state');
  if (!state.unlocked) { gate(state.configured); return; }
  unlocked = true;
  setLocalAI(state.settings.localAI);
  const { ledgerAccess } = await chrome.storage.session.get('ledgerAccess');
  if (!ledgerAccess) { reload(); return; }
  schedule(ledgerAccess.deadline);
  const menu = el('button', { type: 'button', class: 'btn secondary small', text: 'Settings' });
  const lock = el('button', { type: 'button', class: 'btn secondary small', text: 'Lock now' });
  menu.onclick = settings;
  lock.onclick = () => request('lock').then(reload);
  const bar = document.querySelector('.window-bar');
  const controls = bar.querySelector('nav') || el('nav', { class:'vault-actions', 'aria-label':'Ledger controls' });
  controls.append(menu, lock);
  bar.append(controls);
  let lastActivity = 0;
  function activity(event) {
    if (!event.isTrusted || Date.now() - lastActivity < 800) return;
    lastActivity = Date.now();
    request('activity').catch(reload);
  }
  for (const event of ['pointerdown','keydown','input','wheel']) document.addEventListener(event, activity, { capture: true, passive: true });
  const page = location.pathname;
  if (page === '/history/history.html') await import('../history/history.js');
  if (page === '/popup/popup.html') await import('../popup/popup.js');
  if (page === '/review/editor.html') await import('../review/editor.js');
  if (!leaving) document.body.hidden = false;
}
start().catch(err => {
  if (leaving) return;
  document.body.replaceChildren(el('p', { role: 'alert', text: err.message }));
  document.body.hidden = false;
});
