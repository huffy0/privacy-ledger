import { caution, enableMessage, localAIEnabled, localTakeaways } from '../policy/local-ai.js';
import { el } from './widgets.js';

// Share the displayed summary and its exact source with the save button.
export function takeawayView(loadCopy, stored, partial = false, linked = false) {
  const panel = el('details', { class: 'takeaways' });
  const list = el('ul');
  const status = el('p', { class: 'hint', role: 'status' });
  const warning = el('small', { text: caution });
  const caption = partial ? 'Key takeaways from captured excerpt' : linked ? 'Key takeaways (load linked document)' : 'Key takeaways';
  panel.append(el('summary', { text: caption }), status, list, warning);
  let bullets = stored, pending;
  function showStatus(message) { status.textContent = message; }
  async function generate(source = loadCopy) {
    if (!localAIEnabled()) throw Error(enableMessage);
    if (bullets) return bullets;
    pending ||= localTakeaways(source, showStatus).then(result => bullets = result).finally(() => { pending = null; });
    return pending;
  }
  async function show() {
    list.replaceChildren();
    warning.hidden = true;
    if (!localAIEnabled()) { showStatus(enableMessage); return; }
    try {
      const lines = await generate();
      if (!localAIEnabled()) { showStatus(enableMessage); return; }
      list.replaceChildren(...lines.map(text => el('li', { text })));
      showStatus('');
      warning.hidden = false;
    } catch (err) { showStatus(localAIEnabled() ? err.message : enableMessage); }
  }
  panel.ontoggle = () => { if (panel.open) show(); };
  return { panel, generate };
}
