// Read static, form-associated wording. Keep checkbox answers only for recognized consent controls.
(() => {
  const policy = /\b(terms(?:\s+(?:and|&)\s+conditions|\s+of\s+(?:use|service))?|privacy (?:notice|policy|statement)|user agreement|consent (?:form|notice)|conditions of use)\b/i;
  const action = /\b(agree|accept|acknowledge|consent|read|opt[ -]?(?:in|out))\b/i;
  const preference = /\b(marketing|promotional|newsletter|personalized ads|third.party sharing|marketing emails)\b/i;
  const initial = new WeakMap();
  const excluded = 'input,select,textarea,button,[contenteditable],script,style,template,[hidden],[aria-hidden=true]';

  function text(node) {
    if (!node || node.matches?.(excluded)) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    return Array.from(node.childNodes, text).join('');
  }
  const wording = node => text(node).replace(/\s+/g, ' ').trim();
  const refs = (node, attr) => (node.getAttribute(attr) || '').split(/\s+/).filter(Boolean)
    .map(id => document.getElementById(id)).filter(Boolean);
  function associated(control) {
    const nodes = [...new Set([...(control.labels || []), ...refs(control,'aria-labelledby'), ...refs(control,'aria-describedby')])];
    const label = nodes.map(wording).filter(Boolean).join(' ') || control.getAttribute('aria-label') || '';
    const links = nodes.flatMap(n => n.matches('a[href]') ? [n] : [...n.querySelectorAll('a[href]')]);
    const namedPolicy = policy.test(label) || links.some(a => /(?:^|\/)(?:privacy|terms)(?:[./_-]|$)/i.test(a.pathname));
    const explicitConsent = /\b(?:i (?:give (?:my )?)?consent to|i (?:agree|authorize|permit) (?:to )?(?:the (?:use|processing|collection|sharing) of|shar(?:e|ing) my|receiv(?:e|ing) (?:email|offers)))\b/i.test(label);
    if (!(explicitConsent || (namedPolicy && (action.test(label) || policy.exec(label)?.[0].toLowerCase() === label.trim().toLowerCase())) ||
      (preference.test(label) && /\b(agree|accept|consent|allow|receive|send|subscribe|opt[ -]?(in|out))\b/i.test(label)))) return null;
    return { label, links };
  }
  function remember(event) {
    const control = event.target.closest?.('label')?.control || event.target;
    if (control?.type === 'checkbox' && !initial.has(control) && associated(control)) initial.set(control, control.checked);
  }
  document.addEventListener('pointerdown', remember, true);
  document.addEventListener('focusin', remember, true);

  function requirement(control, label) {
    if (control.required) return 'native';
    if (control.getAttribute('aria-required') === 'true') return 'aria';
    if (/\bnot optional\b/i.test(label)) return 'label';
    if (/\b(optional|not (?:required|mandatory))\b/i.test(label)) return 'optional';
    if (/\bmust (?:agree|accept|acknowledge|consent|check)\b|(?:^|[(\[:–—-]\s*)(?:mandatory|required)\b|\b(?:mandatory|required)[).:*!\s]*$/i.test(label)) return 'label';
    return 'unclear';
  }
  function inlineCopy(element, title) {
    if (!element || element.matches(excluded) || element.querySelector('form,input,select,textarea,[contenteditable]') ||
      !element.getClientRects().length || element.closest('[hidden],[aria-hidden=true]')) return null;
    if (element.matches('details:not([open])')) return null;
    const content = wording(element);
    if (!content || content === title) return null;
    return { text: content.slice(0, 80000), partial: content.length > 80000 };
  }
  function fragmentTarget(url) {
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search || !url.hash) return null;
    try { return document.getElementById(decodeURIComponent(url.hash.slice(1))); } catch { return null; }
  }
  function linkInfo(anchor, usedBlocks) {
    let url;
    try { url = new URL(anchor.href); } catch { return null; }
    const title = wording(anchor) || anchor.getAttribute('aria-label') || 'Linked document';
    const target = fragmentTarget(url);
    const inline = inlineCopy(target, title);
    if (inline) usedBlocks.add(target);
    return { title, url: url.href, inline };
  }

  function collect(scope, controls, touched) {
    const notices = [], usedLinks = new Set(), usedBlocks = new Set();
    const belongs = node => scope === (node.closest('form,[role=form]') || document);
    for (const control of controls) {
      if (control.type !== 'checkbox') continue;
      const info = associated(control);
      if (!info) continue;
      if (!initial.has(control)) initial.set(control, touched.has(control) ? null : control.checked);
      info.links.forEach(a => usedLinks.add(a));
      notices.push({ wording: info.label, requirement: requirement(control,info.label),
        choice: { initial: initial.get(control), checked: control.checked, toggled: touched.has(control) },
        documents: info.links.map(a => linkInfo(a, usedBlocks)).filter(Boolean) });
    }
    // For ungrouped controls there is no reliable boundary for standalone page notices.
    if (scope === document) return notices;
    for (const paragraph of scope.querySelectorAll('p')) {
      const content = wording(paragraph);
      if (!belongs(paragraph) || !paragraph.getClientRects().length || paragraph.querySelector('a,input') ||
        !/^(privacy (?:notice|policy|statement)|terms (?:of (?:use|service)|and conditions))\s*[:–—]/i.test(content)) continue;
      const title = policy.exec(content)[0];
      notices.push({wording:title, documents:[{title,inline:inlineCopy(paragraph,title)}]});
    }
    for (const heading of scope.querySelectorAll('summary,h1,h2,h3,h4,h5,h6,legend')) {
      const title = wording(heading);
      if (!belongs(heading) || !policy.test(title) || !heading.getClientRects().length) continue;
      const block = heading.parentElement;
      if (block === scope || usedBlocks.has(block)) continue;
      const inline = inlineCopy(block,title);
      if (!inline) continue;
      usedBlocks.add(block);
      notices.push({ wording: title, documents: [{title, inline}] });
    }
    const standalone = new Map();
    for (const anchor of scope.querySelectorAll('a[href]')) {
      if (usedLinks.has(anchor) || !belongs(anchor) || !anchor.getClientRects().length) continue;
      const doc = linkInfo(anchor, usedBlocks);
      if (!doc || !(policy.test(doc.title) || /(?:^|\/)(?:privacy|terms)(?:[./_-]|$)/i.test(new URL(anchor.href).pathname))) continue;
      // Avoid attributing an entire form or unrelated fields to a standalone notice.
      const parent = anchor.closest('p,small,li,div');
      const context = parent && parent !== scope && !parent.querySelector('input,select,textarea,form') ? wording(parent) : '';
      const group = context && context.length < 1500 ? parent : anchor;
      if (!standalone.has(group)) standalone.set(group,{ wording: group === parent ? context : doc.title, documents: [] });
      standalone.get(group).documents.push(doc);
    }
    return notices.concat([...standalone.values()]);
  }
  globalThis.privacyLedgerNotices = { collect };
})();
