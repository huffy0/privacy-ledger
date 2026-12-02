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
function htmlText(html, url) {
  // Template contents stay inert: no scripts, images, stylesheets or frames are loaded.
  const template = document.createElement('template');
  template.innerHTML = html;
  const tree = template.content;
  tree.querySelectorAll('script,style,template,iframe,object,embed,svg,nav,footer,form,input,textarea,select,button,[hidden],[aria-hidden=true],[contenteditable]').forEach(node => node.remove());
  const fragment = new URL(url).hash.slice(1);
  const anchor = fragment && tree.getElementById(decodeURIComponent(fragment));
  if (fragment && !anchor) throw Error('The linked section was unavailable in the downloaded page.');
  const root = anchor || tree.querySelector('main,article') || tree;
  root.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,section,br,tr').forEach(node => node.append('\n'));
  return root.textContent.replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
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
  const text = type === 'text/plain' ? source.trim() : htmlText(source,url);
  if (!text || text.length > 300000) throw Error('The document is empty or exceeds the 300,000-character text limit.');
  return { format:'text', text };
}
