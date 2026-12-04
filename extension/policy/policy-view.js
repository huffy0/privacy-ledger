import {
  ReplyError,
  MAX_CHARS,
  VERDICT_LABEL,
  buildPrompt,
  checkReply,
  countVerdicts,
  formatResultsText,
  prepareText,
} from './prompt.js';
import { el } from '../shared/widgets.js';

const BADGE_CLASS = { verified: 'ok', unverified: 'warn', not_stated: 'none', not_reported: 'none' };

function button(text, cls, onClick) {
  const b = el('button', { type: 'button', class: cls, text });
  b.addEventListener('click', onClick);
  return b;
}

// read the text of the current page, if any, using a content script. This is used to pre-fill the policy text box
async function readPageText(tabId) {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => (document.body ? document.body.innerText : ''),
  });
  return typeof injection?.result === 'string' ? injection.result : '';
}

function topicCard(topic) {
  return el(
    'article',
    { class: 'topic' },
    el('h3', {}, topic.label, ' ', el('span', { class: `badge ${BADGE_CLASS[topic.verdict]}`, text: VERDICT_LABEL[topic.verdict] })),
    el('p', { class: 'summary', text: topic.summary }),
    topic.verdict === 'unverified'
      ? el('p', { class: 'warn-text', text: 'A quote was not found in the text, so treat this summary as unconfirmed.' })
      : null,
    topic.quotes.map((q) =>
      el(
        'blockquote',
        { class: q.verified ? 'quote' : 'quote missing' },
        q.text,
        el('small', { text: q.verified ? 'Found in the text' : 'Not found in the text' }),
      ),
    ),
  );
}

export async function renderPolicy({ container, tab, onDone }) {
  let copiedText = null;

  const textarea = el('textarea', {
    rows: 6,
    spellcheck: 'false',
    'aria-label': 'Policy text',
    placeholder: 'Paste a privacy policy or terms here, or load the text of this page.',
  });
  const count = el('p', { class: 'hint', text: '0 characters' });
  const updateCount = () => {
    const n = textarea.value.trim().length;
    count.textContent =
      n > MAX_CHARS
        ? `${n.toLocaleString()} characters. Only the first ${MAX_CHARS.toLocaleString()} will be used.`
        : `${n.toLocaleString()} characters`;
  };
  textarea.addEventListener('input', () => {
    updateCount();
    copiedText = null;
  });

  const message = el('p', { class: 'form-msg', role: 'alert' });
  const status = el('p', { class: 'hint', role: 'status' });
  const results = el('div', { class: 'results', 'aria-live': 'polite' });

  const loadBtn = button('Use text from this page', 'btn secondary small', async () => {
    message.textContent = '';
    try {
      textarea.value = await readPageText(tab.id);
      copiedText = null;
      updateCount();
      if (!textarea.value.trim()) message.textContent = 'No text was found on this page.';
    } catch {
      message.textContent = 'Could not read this page. Paste the text instead.';
    }
  });

  // step 2: build a prompt for ChatGPT and copy it to the clipboard. If that fails, show the prompt in a box for manual copying
  const promptBox = el('textarea', { rows: 6, readonly: true, spellcheck: 'false', 'aria-label': 'Full prompt' });
  const promptDetails = el('details', {}, el('summary', { text: 'Show the full prompt' }), promptBox);
  const chatLink = el('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noopener', text: 'Open ChatGPT' });

  const copyBtn = button('Copy prompt for ChatGPT', 'btn', async () => {
    message.textContent = '';
    status.textContent = '';
    const { text, truncated } = prepareText(textarea.value);
    if (text.length < 200) {
      message.textContent = 'That text is too short to be a privacy policy. Load or paste the full policy.';
      return;
    }
    const prompt = buildPrompt(text);
    copiedText = text;
    promptBox.value = prompt;
    try {
      await navigator.clipboard.writeText(prompt);
      status.textContent =
        'Prompt copied. Paste it into ChatGPT, then paste its answer in the box below.' +
        (truncated ? ` The text was cut to the first ${MAX_CHARS.toLocaleString()} characters.` : '');
    } catch {
      promptDetails.open = true;
      promptBox.select();
      status.textContent = 'Could not copy automatically. Copy the prompt from the box below instead.';
    }
  });

  const replyBox = el('textarea', {
    rows: 6,
    spellcheck: 'false',
    'aria-label': "ChatGPT's answer",
    placeholder: "Paste ChatGPT's answer here.",
  });

  function showResults(result) {
    const counts = countVerdicts(result.topics);
    const copy = button('Copy results', 'btn secondary small', async () => {
      try {
        await navigator.clipboard.writeText(formatResultsText(result));
        status.textContent = 'Copied.';
      } catch {
        status.textContent = 'Could not copy.';
      }
    });
    results.replaceChildren(
      ...[
        el('p', { class: 'tally', text: `${counts.found} of 5 topics found, ${counts.verified} with every quote verified.` }),
        ...result.topics.map(topicCard),
        el('p', {
          class: 'hint',
          text: 'AI summary that you pasted in. It can miss things or be wrong, so check each quote. Not legal advice. Results are not saved.',
        }),
        copy,
      ].filter(Boolean),
    );
  }

  const checkBtn = button('Check answer', 'btn', () => {
    message.textContent = '';
    status.textContent = '';
    results.replaceChildren();
    try {
      showResults(checkReply({ policyText: copiedText ?? textarea.value, reply: replyBox.value }));
    } catch (err) {
      message.textContent = err instanceof ReplyError ? err.message : 'Something went wrong. Please try again.';
    }
  });
  const backBtn = button('Back', 'btn secondary', () => onDone());

  container.replaceChildren(
    el('h2', { text: 'Summarize a privacy policy (AI)' }),
    el('p', {
      class: 'callout',
      text: 'This extension sends nothing anywhere. It builds a prompt that you copy into ChatGPT yourself, then checks the answer you paste back against the policy text. Your saved records and form entries are never part of the prompt.',
    }),
    el('h3', { text: '1. Policy text' }),
    el('div', { class: 'actions' }, loadBtn),
    textarea,
    count,
    el('h3', { text: '2. Ask ChatGPT' }),
    el('p', { class: 'hint', text: 'Tip: use a temporary chat if your ChatGPT account offers one.' }),
    el('div', { class: 'actions' }, copyBtn, chatLink),
    promptDetails,
    el('h3', { text: '3. Check the answer' }),
    replyBox,
    el('div', { class: 'actions' }, checkBtn, backBtn),
    message,
    status,
    results,
  );
}
