import { el } from './widgets.js';

export function revisitDescription(receipt) {
  const lines = ['Review the information shared with ' + receipt.domain + '.'];
  const categories = [...new Set(receipt.categories || [])];
  if (categories.length) lines.push('Information shared: ' + categories.join(', '));
  for (const choice of receipt.consentChoices || []) lines.push(choice.type + ': ' + choice.choice);
  for (const n of receipt.evidence?.notices || []) {
    if (n.choice) lines.push(n.wording + ' — ' + (n.choice.checked ? 'Checked' : 'Unchecked') +
      (receipt.evidence.submittedAt ? ' at observed submission' : ' when last observed'));
  }
  return lines.join('\n');
}

const utc = date => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export function calendarLink(platform, { title, description, start, end }) {
  if (platform === 'google') {
    const url = new URL('https://calendar.google.com/calendar/render');
    url.search = new URLSearchParams({ action: 'TEMPLATE', text: title, details: description, dates: utc(start) + '/' + utc(end) });
    return url.href;
  }
  if (platform !== 'outlook') throw Error('Choose a calendar.');
  const url = new URL('https://outlook.live.com/calendar/0/deeplink/compose');
  url.search = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent',
    subject: title, body: description, startdt: start.toISOString(), enddt: end.toISOString() });
  return url.href;
}

function escapeText(text) {
  return text.replace(/\\/g, '\\\\').replace(/\r\n|[\r\n]/g, '\\n').replace(/[,;]/g, c => '\\' + c);
}
function fold(line) {
  const encoder = new TextEncoder();
  let out = '', length = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (length + size > 75) { out += '\r\n '; length = 1; }
    out += char;
    length += size;
  }
  return out;
}
export function calendarFile({ title, description, start, end }) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Privacy Ledger//Revisit//EN', 'BEGIN:VEVENT',
    'UID:' + crypto.randomUUID() + '@privacy-ledger', 'DTSTAMP:' + utc(new Date()),
    'DTSTART:' + utc(start), 'DTEND:' + utc(end), 'SUMMARY:' + escapeText(title),
    'DESCRIPTION:' + escapeText(description), 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

export function revisitSection(getReceipt) {
  const details = el('details', {}, el('summary', { text: 'Create calendar event' }));
  const section = el('fieldset', { class: 'revisit' }, el('legend', { text: 'Reminder to revisit your information' }), details);
  let lastDescription;
  details.ontoggle = () => {
    if (!details.open) return;
    const receipt = getReceipt();
    const existing = details.querySelector('textarea');
    if (existing) {
      if (existing.value === lastDescription) existing.value = lastDescription = revisitDescription(receipt);
      return;
    }
    const title = el('input', { type: 'text', required: true, value: 'Review information shared with ' + receipt.domain });
    const description = el('textarea', { rows: 4 });
    description.value = lastDescription = revisitDescription(receipt);
    const start = el('input', { type: 'datetime-local', required: true });
    const minutes = el('select', {}, [15, 30, 60].map(n => el('option', { value: n, text: n + ' minutes' })));
    const platform = el('select', {}, [['ics','Other calendar (.ics file)'], ['google','Google Calendar'], ['outlook','Outlook']].map(
      ([value, text]) => el('option', { value, text })));
    const submit = el('button', { type: 'submit', class: 'btn', text: 'Download event (.ics)' });
    const hint = el('small', { class:'hint', text:'Download the event and import it into your calendar.' });
    platform.onchange = () => {
      const provider = platform.selectedOptions[0].textContent;
      submit.textContent = platform.value === 'ics' ? 'Download event (.ics)' : 'Open in ' + provider;
      hint.textContent = platform.value === 'ics' ? 'Download the event and import it into your calendar.' :
        'Opening ' + provider + ' shares the event title, description, and scheduled time with it.';
    };
    const status = el('p', { role:'status', class:'hint' });
    const form = el('form', {}, el('label', {}, 'Event title', title), el('label', {}, 'Event description', description),
      el('label', {}, 'Start (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')', start),
      el('label', {}, 'Duration', minutes), el('label', {}, 'Calendar', platform), hint, submit, status);
    form.onsubmit = event => {
      event.preventDefault();
      status.textContent = '';
      const from = new Date(start.value);
      if (!Number.isFinite(from.getTime()) || !title.value.trim()) { status.textContent = 'Enter a title and a valid local start time.'; return; }
      const shownTime = new Date(+from - from.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      if (shownTime !== start.value) { status.textContent = 'Choose a time that exists in your local time zone.'; return; }
      const data = { title: title.value.trim(), description: description.value, start: from, end: new Date(+from + Number(minutes.value) * 60000) };
      if (platform.value === 'ics') {
        const blob = URL.createObjectURL(new Blob([calendarFile(data)], { type:'text/calendar;charset=utf-8' }));
        el('a', { href: blob, download: 'privacy-ledger-review.ics' }).click();
        setTimeout(() => URL.revokeObjectURL(blob), 1000);
      } else {
        const href = calendarLink(platform.value, data);
        if (href.length > 8000) { status.textContent = 'Shorten the event description or download the complete event as an .ics file.'; return; }
        el('a', { href, target:'_blank', rel:'noopener noreferrer' }).click();
      }
    };
    details.append(form);
  };
  return section;
}
