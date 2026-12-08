(() => {
  const AUTOCOMPLETE = [
    [/^email$/, 'Email address'],
    [/^given-name$/, 'First name'],
    [/^family-name$/, 'Last name'],
    [/^name$/, 'Full name'],
    [/^tel/, 'Phone number'],
    [/^bday/, 'Date of birth'],
    [/^(street-address|address-line\d|postal-code|address-level\d|country|country-name)$/, 'Home address'],
    [/^username$/, 'Username'],
    [/password$/, 'Password'],
    [/^cc-/, 'Payment card'],
    [/^sex$/, 'Gender'],
    [/^organization/, 'Employer or job title'],
  ];

  const TYPE = { email: 'Email address', tel: 'Phone number', password: 'Password', file: 'File upload' };

  const TEXT = [
    ['Username', /\buser ?name\b|\blogin\b|\bhandle\b|\bscreen name\b/],
    ['Password', /\bpass ?word\b|\bpasscode\b|\bpin\b/],
    ['Payment card', /\bcard\b|\bcredit\b|\bcvv\b|\bcvc\b|\bexpir/],
    ['Government ID', /\bssn\b|\bsin\b|social (insurance|security)|\bpassport\b|driver'?s? licen[sc]e|\bnational id\b/],
    ['Email address', /\be ?mail\b/],
    ['Phone number', /\bphone\b|\bmobile\b|\bcell\b|\btel\b|\btelephone\b/],
    ['Date of birth', /\bbirth|\bdob\b|\bbirthday\b/],
    ['Home address', /\baddress\b|\bstreet\b|\bcity\b|\bpostal\b|\bzip\b|\bprovince\b|\bstate\b|\bcountry\b/],
    ['Gender', /\bgender\b|\bsex\b/],
    ['Employer or job title', /\bemployer\b|\bcompany\b|\borganization\b|\bjob\b|\boccupation\b/],
    ['Security question', /security question|\bmaiden\b/],
    ['Full name', /\b(?:first (?:and|&) last|given (?:and|&) family) names?\b/],
    ['First name', /\b(?:(?:first|given) ?names?|forenames?|fname)\b/],
    ['Last name', /\b(?:(?:last|family) ?names?|surnames?|lname)\b/],
    ['Full name', /\bfull ?name\b|^(?:(?:your|legal) )?name(?:\s*\(?required\)?)?$/],
  ];

  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

  function normalize(raw) {
    return String(raw || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_\-.\[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function classify(control) {
    const ac = (control.getAttribute('autocomplete') || '').trim().toLowerCase().split(/\s+/).pop();
    const type = (control.getAttribute('type') || '').toLowerCase();
    if (ac === 'username' && ['email', 'tel'].includes(type)) return { category: TYPE[type], evidence: 'input type' };
    if (ac === 'username') {
      const label = normalize(visibleLabel(control) || control.getAttribute('placeholder'));
      const email = /\be ?mail\b/.test(label);
      const phone = /\b(phone|mobile|telephone)\b/.test(label);
      if (email !== phone && !/\buser ?name\b/.test(label)) {
        return { category: email ? 'Email address' : 'Phone number', evidence: 'label' };
      }
    }
    if (ac) {
      for (const [re, category] of AUTOCOMPLETE) if (re.test(ac)) return { category, evidence: 'autocomplete' };
    }
    if (Object.hasOwn(TYPE, type)) return { category: TYPE[type], evidence: 'input type' };

    const sources = [
      ['label', fieldLabel(control)],
      ['field name', `${control.name || ''} ${control.id || ''}`],
      ['placeholder', control.getAttribute('placeholder') || ''],
      ['aria-label', control.getAttribute('aria-label') || ''],
    ];
    let genericName = null;
    for (const [evidence, raw] of sources) {
      const text = normalize(raw);
      if (!text) continue;
      for (const [category, re] of TEXT) {
        if (!re.test(text)) continue;
        if (category === 'Full name' && text === 'name') {
          genericName = { category, evidence };
          break;
        }
        return { category, evidence };
      }
    }
    return genericName;
  }


  function staticText(node) {
    if (!node || node.matches?.('input, select, textarea, [contenteditable], script, style')) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    return Array.from(node.childNodes, staticText).join(' ');
  }

  function visibleLabel(control) {
    const referenced = (control.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map(id => staticText(document.getElementById(id))).join(' ').trim();
    const name = [...(control.labels || [])].map(staticText).join(' ').trim()
      || referenced || control.getAttribute('aria-label') || '';
    return name.replace(/\s+/g, ' ').trim();
  }

  function fieldLabel(control) {
    return visibleLabel(control) || control.getAttribute('placeholder') || control.name || control.id || '';
  }

  const UTILITY_TEXT = /\b(search|rename|filter|find)\b/;
  const UTILITY_NAME = /^(q|s|query|keyword|keywords)$/i;
  function isUtilityControl(control) {
    const type = (control.getAttribute('type') || '').toLowerCase();
    if (type === 'search' || (control.getAttribute('role') || '').toLowerCase() === 'searchbox') return true;
    if (classify(control)) return false;
    if (UTILITY_NAME.test(control.name || '')) return true;
    return UTILITY_TEXT.test(normalize(`${fieldLabel(control)} ${control.getAttribute('placeholder') || ''}`));
  }


  function worthRecording(fields, noticeCount = 0) {
    return noticeCount > 0 || fields.length >= 2 || fields.some(field => field.checkbox || field.category);
  }

  globalThis.privacyLedgerFields = { classify, fieldLabel, visibleLabel, skipTypes: SKIP_TYPES, isUtilityControl, worthRecording };
})();
