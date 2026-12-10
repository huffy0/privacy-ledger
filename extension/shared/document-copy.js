// Runs in an unlocked extension view after an explicit click.
async function readBytes(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('The document has no readable body.');
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 1024 * 1024) {
      await reader.cancel();
      throw Error('This document exceeds the 1 MiB copy limit.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
const omitted = new Set(['head', 'script', 'style', 'template', 'iframe', 'object', 'embed', 'svg',
  'nav', 'footer', 'form', 'input', 'textarea', 'select', 'button']);
const blocks = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'br', 'tr']);

function isHidden(node) {
  return node.attrs?.some(({ name, value }) => name === 'hidden' || name === 'contenteditable' ||
    (name === 'aria-hidden' && value.toLowerCase() === 'true'));
}

// Walk plain parser objects, emitting visible elements, text, and paragraph breaks.
// An explicit stack also handles deeply nested notices without recursive calls.
function* visibleParts(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node === '\n') { yield '\n'; continue; }
    if (omitted.has(node.tagName) || isHidden(node)) continue;
    if (node.nodeName === '#text') { yield node.value; continue; }
    if (node.tagName) yield node;
    if (blocks.has(node.tagName)) { yield '\n'; stack.push('\n'); }
    const children = node.childNodes || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

async function htmlText(html, url) {
  // No browser elements are created from website markup or its event attributes.
  const { parse } = await import('../vendor/parse5.js');
  const fragment = decodeURIComponent(new URL(url).hash.slice(1));
  let root;
  for (const part of visibleParts(parse(html))) {
    if (typeof part === 'string') continue;
    if (fragment) {
      if (part.attrs.some(({ name, value }) => name === 'id' && value === fragment)) {
        root = part;
        break;
      }
    } else {
      if (part.tagName === 'main' || part.tagName === 'article') {
        root = part;
        break;
      }
      if (part.tagName === 'body') root = part;
    }
  }
  if (fragment && !root) throw Error('The linked section was unavailable in the downloaded page.');
  if (!root) return '';
  const chunks = [];
  for (const part of visibleParts(root)) {
    if (typeof part === 'string') chunks.push(part);
  }
  return chunks.join('').replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
export async function fetchCopy(url) {
  const response = await fetch(url, { credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    signal:AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('The website returned HTTP ' + response.status + '.');
  const type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!['application/pdf','text/html','application/xhtml+xml','text/plain'].includes(type)) throw Error('This document format cannot be copied.');
  const bytes = await readBytes(response);
  if (type === 'application/pdf') {
    let binary = '';
    for (let i=0; i<bytes.length; i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
    if (!binary.startsWith('%PDF-')) throw Error('The response was not a PDF.');
    return { format:'pdf', data:btoa(binary) };
  }
  const charset = /charset=["']?([\w.-]+)/i.exec(response.headers.get('content-type'))?.[1] || 'utf-8';
  const source = new TextDecoder(charset).decode(bytes);
  const text = type === 'text/plain' ? source.trim() : await htmlText(source, url);
  if (!text || text.length > 300000) throw Error('The document is empty or exceeds the 300,000-character text limit.');
  return { format:'text', text };
}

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
      if (length > 300000) throw Error('This PDF exceeds the 300,000-character text limit.');
      pages.push(text);
      page.cleanup();
    }
    return pages.join('\n');
  } finally { await task.destroy(); }
}

export async function documentText(copy) {
  const text = copy.format === 'pdf' ? await pdfText(copy.data) : copy.text;
  if (!text?.trim()) throw Error('There is no readable text in this document.');
  return text;
}
