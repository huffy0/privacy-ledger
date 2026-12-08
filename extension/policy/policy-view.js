import { findDeletionGuidance } from './deletion.js';
import { deletionSection } from '../shared/deletion-view.js';
import { takeawayView } from '../shared/takeaway-view.js';
import {
  ReplyError,
  MAX_CHARS,
  MAX_QUOTE_CHARS,
  MIN_CHARS,
  SUMMARY_NOTE,
  VERDICT_LABEL,
  buildPrompt,
  checkReply,
  countVerdicts,
  formatResultsText,
  prepareText,
  truncationNote,
} from './prompt.js';
import { el } from '../shared/widgets.js';

const BADGE_CLASS = { verified: 'ok', unverified: 'warn', not_stated: 'none', not_reported: 'none', invalid: 'warn' };

function button(text, cls, onClick) {
  const b = el('button', { type: 'button', class: cls, text });
  b.addEventListener('click', onClick);
  return b;
}

async function readPageText(tabId) {
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const selected = String(window.getSelection ? window.getSelection() : '').trim();
      if (selected) return { text: selected, selected: true };
      return { text: document.body ? document.body.innerText : '', selected: false };
    },
  });
  const result = injection?.result;
  return result && typeof result.text === 'string' ? result : { text: '', selected: false };
}

function topicCard(topic) {
  const checked = topic.verdict === 'verified' || topic.verdict === 'unverified';
  const warning =
    topic.verdict !== 'unverified'
      ? null
      : topic.quotes.length === 0
        ? 'No quote was given for this summary, so nothing could be matched.'
        : 'A quote was not matched in the text, so treat this summary as unconfirmed.';
  return el(
    'article',
    { class: 'topic' },
    el('h3', {}, topic.label, ' ', el('span', { class: `badge ${BADGE_CLASS[topic.verdict]}`, text: VERDICT_LABEL[topic.verdict] })),
    el('p', { class: 'summary' }, checked ? el('small', { class: 'ai-tag', text: `${SUMMARY_NOTE}: ` }) : null, topic.summary),
    warning ? el('p', { class: 'warn-text', text: warning }) : null,
    topic.quotes.map((q) =>
      el(
        'blockquote',
        { class: q.verified ? 'quote' : 'quote missing' },
        q.text,
        el('small', {
          text: q.tooLong
            ? `Over ${MAX_QUOTE_CHARS} characters, not matched`
            : q.verified
              ? 'Matched in the text'
              : 'Not matched in the text',
        }),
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
        ? `${n.toLocaleString()} characters. The manual AI prompt uses the first ${MAX_CHARS.toLocaleString()}.`
        : `${n.toLocaleString()} characters`;
  };

  const local = el('div');
  function resetLocal() {
    const text = textarea.value.trim();
    const ai = takeawayView(() => {
      if (!text) throw Error('Load or paste the policy text first.');
      return { format: 'text', text };
    });
    local.replaceChildren(ai.panel);
    if (text) local.append(deletionSection(findDeletionGuidance(text)));
  }
  resetLocal();
  function clearForNewSource() {
    resetLocal();
    copiedText = null;
    promptBox.value = '';
    promptDetails.open = false;
    replyBox.value = '';
    results.replaceChildren();
    message.textContent = '';
    status.textContent = '';
  }
  textarea.addEventListener('input', () => {
    updateCount();
    scope.textContent = '';
    clearForNewSource();
  });

  const scope = el('p', { class: 'hint' });
  const message = el('p', { class: 'form-msg', role: 'alert' });
  const status = el('p', { class: 'hint', role: 'status' });
  const results = el('div', { class: 'results', 'aria-live': 'polite' });

  const loadBtn = button('Use selected text, or this page', 'btn secondary small', async () => {
    message.textContent = '';
    try {
      const page = await readPageText(tab.id);
      textarea.value = page.text;
      clearForNewSource();
      updateCount();
      scope.textContent = page.selected
        ? 'Loaded the text you selected on the page. Check it before you copy the prompt.'
        : 'Loaded the whole page. Delete anything that is not part of the policy, such as names, order numbers or account details, before you copy the prompt.';
      if (!textarea.value.trim()) message.textContent = 'No text was found on this page.';
    } catch {
      message.textContent = 'Could not read this page. Paste the text instead.';
    }
  });

  const promptBox = el('textarea', { rows: 6, readonly: true, spellcheck: 'false', 'aria-label': 'Full prompt' });
  const promptDetails = el('details', {}, el('summary', { text: 'Show the full prompt' }), promptBox);
  const chatLink = el('a', { href: 'https://chatgpt.com/', target: '_blank', rel: 'noopener', text: 'Open ChatGPT' });

  const copyBtn = button('Copy prompt for ChatGPT', 'btn', async () => {
    message.textContent = '';
    status.textContent = '';
    const { text, truncated } = prepareText(textarea.value);
    if (text.length < MIN_CHARS) {
      message.textContent = `That text is too short to be a privacy policy (under ${MIN_CHARS} characters). Load or paste the full policy.`;
      return;
    }
    const prompt = buildPrompt(text);
    copiedText = textarea.value;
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
    const tally =
      `${counts.found} of 5 topics found, ${counts.verified} with every quote matched.` +
      (counts.invalid ? ` ${counts.invalid} could not be used.` : '');
    results.replaceChildren(
      ...[
        el('p', { class: 'tally', text: tally }),
        result.meta.truncated ? el('p', { class: 'warn-text', text: truncationNote() }) : null,
        ...result.topics.map(topicCard),
        el('p', {
          class: 'hint',
          text: 'AI answer that you pasted in. Only its quotes were matched against the policy text. A summary can still be wrong or miss things, so read the quotes yourself. Not legal advice. Results are not saved.',
        }),
        copy,
      ].filter(Boolean),
    );
  }

  const checkBtn = button('Check answer', 'btn', () => {
    message.textContent = '';
    status.textContent = '';
    results.replaceChildren();
    if (copiedText === null) {
      message.textContent = "Copy the prompt for this policy text first, then paste ChatGPT's answer here.";
      return;
    }
    try {
      showResults(checkReply({ policyText: copiedText, reply: replyBox.value }));
    } catch (err) {
      message.textContent = err instanceof ReplyError ? err.message : 'Something went wrong. Please try again.';
    }
  });
  const backBtn = button('Back', 'btn secondary', () => onDone());

  container.replaceChildren(
    el('h2', { text: 'Summarize a privacy policy (AI)' }),
    el('p', {
      class: 'callout',
      text: 'Use Chrome’s local AI for key takeaways, or copy a prompt into an AI tool and paste its answer back to check the quotes. Review the policy text before sharing it.',
    }),
    el('h3', { text: '1. Policy text' }),
    el('p', {
      class: 'hint',
      text: 'Select just the policy on the page first, or paste it. Whatever is in this box is what goes into the prompt, so remove anything that is not the policy.',
    }),
    el('div', { class: 'actions' }, loadBtn),
    textarea,
    count,
    scope,
    local,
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
