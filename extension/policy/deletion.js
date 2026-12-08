// Keep source sentences intact so contacts, conditions and exceptions stay attributable.
const deletion = /\b(?:delet(?:e|ed|ing|ion)|eras(?:e|ed|ure|ing)|remov(?:e|ed|al|ing)|right to be forgotten)\b/i;
const data = /\b(?:data|information|records?|details|content|profile)\b/i;
const request = /\b(?:(?:deletion|erasure) requests?|right to (?:deletion|erasure|be forgotten)|request (?:the )?(?:deletion|erasure))\b/i;
const userAction = /\b(?:you(?:r)?|my|requests?|rights?|ask|to delete|to erase|how to remove|data (?:deletion|erasure|removal))\b/i;
const automatic = /\b(?:we(?: will| may| automatically| routinely)?) (?:delete|erase|remove)\b|\bautomatically (?:deleted|erased|removed)\b/i;
const onRequest = /\b(?:upon|on|at your) request\b|\b(?:you (?:can|may)|request (?:that|deletion|erasure))\b/i;
const browserOnly = /\b(?:cookies?|cache|browsing history)\b/i;
const method = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|\b(?:settings|privacy portal|privacy request portal|(?:this|our|the following) form|request form|web form|online form|contact form|help cent(?:er|re)|dashboard|feedback form|support ticket)\b|\b(?:email|contact|write to|call|writing to|contacting|emailing|e-mailing)\s+(?:us|our|the|at)\b/i;
const step = /^(?:\d+[.)]\s*)?(?:to do (?:so|this)|to make (?:a|this) request)?[,\s]*(?:please\s+)?(?:go to|open|sign in|log in|select|click|tap|choose|visit|fill (?:in|out)|submit|email|write to|contact|call|confirm|navigate to|send)\b/i;
const rightsProcedure = /\b(?:exercise|use|invoke)\s+(?:(?:any|all|one) of )?(?:these|those|your|the above)\s+(?:privacy |data (?:protection )?)?rights\b/i;
const unavailable = /\b(?:cannot|can’t|can't|unable to|do not allow|do not (?:delete|erase)|not (?:available|possible))\b/i;
const qualification = /\b(?:include (?:your|the)|verify (?:the request|your email)|we (?:will|may) confirm your request|verify your identity|identity verification|proof of identity|subject line|we (?:may |must |will )?(?:retain|keep)|except where|unless required)\b/i;
const unrelated = /\b(?:unsubscribe|marketing|cookie|billing quer(?:y|ies)|sales|press inquiries)\b/i;
const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

export const deletionTitle = 'How to delete your data';
export const deletionLabels = {
  instructions: 'The policy gives the following instructions.',
  mentioned: 'The text mentions data deletion. No clear request method was found.',
  account: 'The text describes account deletion. Check which personal data the website will erase or retain.',
  missing: 'No data deletion instructions were found in the text analyzed.'
};

export function findDeletionGuidance(text) {
  const parts = text.split(/\r?\n/).flatMap(line => {
    // Keep list numbers with their steps. The sentence segmenter splits after “1.”.
    if (/^\s*\d+[.)]\s+/.test(line)) return [line.trim()];
    return Array.from(segmenter.segment(line), item => item.segment.trim()).filter(Boolean);
  });
  const instructions = new Set();
  const mentions = new Set();
  const accounts = new Set();
  let lastDataMention = -Infinity;

  for (let i = 0; i < parts.length; i++) {
    const line = parts[i];
    const serviceAction = automatic.test(line) && !onRequest.test(line);
    const mentionsDeletion = deletion.test(line) && userAction.test(line) && !serviceAction && !browserOnly.test(line);
    const dataMention = mentionsDeletion && (data.test(line) || request.test(line));
    const accountMention = mentionsDeletion && /\baccount\b/i.test(line);
    // Connect a separate rights-request procedure only to a nearby explicit right.
    const generalRoute = i - lastDataMention <= 8 && rightsProcedure.test(line) && method.test(line);
    if (!dataMention && !accountMention && !generalRoute) continue;
    if (dataMention) {
      mentions.add(line);
      if (unavailable.test(line) && !onRequest.test(line)) continue;
      lastDataMention = i;
    }
    const passages = [line];
    let actionable = method.test(line) || (step.test(line) && mentionsDeletion);
    for (let j = i + 1; j < parts.length && j <= i + 5; j++) {
      const next = parts[j];
      if (unrelated.test(next) || (!step.test(next) && !qualification.test(next))) break;
      actionable ||= step.test(next);
      passages.push(next);
    }
    if (generalRoute) {
      instructions.add(parts[lastDataMention]);
    }
    if (dataMention || generalRoute) {
      if (actionable) passages.forEach(p => instructions.add(p));
    } else {
      passages.forEach(p => accounts.add(p));
    }
  }

  if (instructions.size) return { status: 'instructions', quotes: [...instructions] };
  if (mentions.size) return { status: 'mentioned', quotes: [...mentions] };
  if (accounts.size) return { status: 'account', quotes: [...accounts] };
  return { status: 'missing', quotes: [] };
}
