// Only Chrome's built-in on-device API is used. No model endpoint or polyfill.
export const enableMessage = 'Enable local AI in Settings to see key takeaways.';
export const caution = 'AI can make mistakes. Check the original document.';
let enabled = false;
let lifetime = new AbortController();

export function setLocalAI(value) {
  enabled = value === true;
  if (!enabled) {
    lifetime.abort();
    lifetime = new AbortController();
  }
}
export const localAIEnabled = () => enabled;

async function pdfText(data) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({
    data: Uint8Array.from(atob(data), c => c.charCodeAt(0)),
    isEvalSupported: false, useSystemFonts: false, useWorkerFetch: false, useWasm: false
  });
  try {
    const pdf = await task.promise;
    const pages = [];
    let length = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map(item => item.str || '').join(' ');
      length += text.length;
      if (length > 300000) throw Error('This PDF is too long for local takeaways.');
      pages.push(text);
      page.cleanup();
    }
    return pages.join('\n');
  } finally { await task.destroy(); }
}

export async function documentText(copy) {
  const text = copy.format === 'pdf' ? await pdfText(copy.data) : copy.text;
  if (!text?.trim()) throw Error('There is no readable text to summarize in this document.');
  return text;
}

// Chrome signals when an input exceeds this device's token quota. Cover the whole
// document in that case, then summarize the partial results into one short list.
async function summarizeText(session, text, signal) {
  const options = { signal, context: 'Summarize the policy as up to three concise bullets. Preserve conditions, exceptions, and which records each duration applies to.' };
  try { return await session.summarize(text, options); }
  catch (err) {
    if (err.name !== 'QuotaExceededError' || text.length < 1000) throw err;
  }
  const middle = Math.floor(text.length / 2);
  const space = text.lastIndexOf(' ', middle);
  const cut = space > middle / 2 ? space + 1 : middle;
  const left = await summarizeText(session, text.slice(0, cut), signal);
  const right = await summarizeText(session, text.slice(cut), signal);
  return session.summarize(left + '\n' + right, options);
}

function parseTakeaways(answer) {
  const bullets = answer.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const marker = /^(?:[-*+•]|\d+[.)])\s+/;
  const points = [];
  for (const line of bullets) {
    if (marker.test(line)) points.push(line.replace(marker, ''));
    else if (points.length) points[points.length - 1] += ' ' + line;
  }
  const result = (points.length ? points : bullets).slice(0, 3)
    .map(line => line.replace(/\*\*/g, '').trim()).filter(Boolean);
  if (!result.length || result.some(line => line.length > 1200)) throw Error('Chrome did not return short key takeaways. Try again.');
  return result;
}

export async function localTakeaways(loadCopy, progress = () => {}) {
  if (!enabled) throw Error(enableMessage);
  const { signal } = lifetime;
  const api = globalThis.Summarizer;
  const options = { type: 'key-points', length: 'short', format: 'markdown', outputLanguage: 'en' };
  progress('Checking on-device AI…');
  // Chrome can leave availability pending while its model service is starting.
  let timeout;
  let availability;
  try {
    availability = api && await Promise.race([api.availability(options), new Promise(resolve => {
      timeout = setTimeout(() => resolve('pending'), 7000);
    })]);
  } finally { clearTimeout(timeout); }
  if (availability === 'pending') throw Error('Chrome’s local model is still initializing. Try key takeaways again later.');
  if (!availability || availability === 'unavailable') {
    throw Error('On-device AI is unavailable in this Chrome profile or on this device.');
  }
  signal.throwIfAborted();
  const creating = { ...options, signal };
  if (availability === 'downloadable' || availability === 'downloading') {
    progress('Downloading Chrome’s local model…');
    creating.monitor = monitor => monitor.addEventListener('downloadprogress', event => {
      progress('Downloading Chrome’s local model… ' + Math.round(event.loaded * 100) + '%');
    });
  } else {
    progress('Summarizing on this device…');
  }
  const session = await api.create(creating);
  try {
    const copy = await loadCopy();
    signal.throwIfAborted();
    const text = await documentText(copy);
    progress('Summarizing on this device…');
    const answer = await summarizeText(session, text, signal);
    signal.throwIfAborted();
    return parseTakeaways(answer);
  } finally { session.destroy(); }
}
