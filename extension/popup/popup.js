import { addRecord, listRecords, ValidationError } from '../storage/storage.js';
import { createRecordForm, el } from '../shared/widgets.js';
import { detectCandidates, renderReview } from '../review/review.js';

const siteBox = document.getElementById('site');
const view = document.getElementById('view');
const statusEl = document.getElementById('status');

const say = (text) => {
  statusEl.textContent = text;
};

// get the current active tab and extract its domain if it's an HTTP or HTTPS URL
async function currentSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const url = new URL(tab?.url ?? '');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { tab, domain: null };
    return { tab, domain: url.hostname.replace(/^www\./, '') };
  } catch {
    return { tab, domain: null };
  }
}

async function main() {
  const { tab, domain } = await currentSite();
  if (!domain) {
    siteBox.replaceChildren(el('p', { class: 'hint', text: 'Open a website (http or https) to record what you shared with it, or use History to review saved records.' }));
    view.replaceChildren();
    return;
  }
  const count = (await listRecords()).filter((r) => r.domain === domain).length;
  siteBox.replaceChildren(
    el(
      'p',
      { class: 'site-line' },
      el('strong', { text: domain }),
      el('span', { class: 'hint', text: count ? `  ${count} saved record${count === 1 ? '' : 's'}` : '  No records yet' }),
    ),
  );
  showRecordView(tab, domain);
}

function showRecordView(tab, domain) {
  const form = createRecordForm();
  const save = el('button', { type: 'button', class: 'btn', text: 'Save record' });
  const suggest = el('button', { type: 'button', class: 'btn secondary', text: 'Suggest from this page' });

  save.addEventListener('click', async () => {
    try {
      await addRecord({ domain, source: 'manual', ...form.getDraft() });
      await main();
      say(`Saved for ${domain}.`);
    } catch (err) {
      form.showMessage(err instanceof ValidationError ? err.errors.join(' ') : 'Could not save. Please try again.');
    }
  });

  suggest.addEventListener('click', async () => {
    suggest.disabled = true;
    say('Reading field labels on this page. What you typed is not read.');
    try {
      const detection = await detectCandidates(tab.id);
      say('');
      renderReview({
        container: view,
        domain,
        detection,
        onDone: async (saved) => {
          await main();
          say(saved ? `Saved for ${domain}.` : '');
        },
      });
    } catch {
      say('');
      form.showMessage('Could not read this page. Open the registration page itself, or record manually.');
      suggest.disabled = false;
    }
  });

  view.replaceChildren(
    el('h2', { text: 'Record what you shared' }),
    form.root,
    el('div', { class: 'actions' }, save, suggest),
  );
}

main();