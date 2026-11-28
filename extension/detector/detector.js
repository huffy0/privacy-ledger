// PLACEHOLDER detector. Role B owns this file and will replace the logic.
(() => {
  const AUTOCOMPLETE = [
    [/^email$/, 'Email address'],
    [/^(name|given-name|additional-name|family-name|honorific-prefix|honorific-suffix|nickname)$/, 'Full name'],
    [/^tel/, 'Phone number'],
    [/^bday/, 'Date of birth'],
    [/^(street-address|address-line\d|postal-code|address-level\d|country|country-name)$/, 'Home address'],
    [/^username$/, 'Username'],
    [/password$/, 'Password'],
    [/^cc-/, 'Payment card'],
    [/^sex$/, 'Gender'],
    [/^organization/, 'Employer or job title'],
  ];

  const TYPE = { email: 'Email address', tel: 'Phone number', password: 'Password' };

  // Order matters: the first matching rule wins for each field.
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
    ['Full name', /\bname\b/],
  ];

  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'checkbox', 'radio', 'search']);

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
    if (ac) {
      for (const [re, category] of AUTOCOMPLETE) if (re.test(ac)) return { category, evidence: 'autocomplete' };
    }
    const type = (control.getAttribute('type') || '').toLowerCase();
    if (TYPE[type]) return { category: TYPE[type], evidence: 'input type' };

    const sources = [
      ['label', [...(control.labels || [])].map((l) => l.textContent).join(' ')],
      ['field name', `${control.name || ''} ${control.id || ''}`],
      ['placeholder', control.getAttribute('placeholder') || ''],
      ['aria-label', control.getAttribute('aria-label') || ''],
    ];
    for (const [evidence, raw] of sources) {
      const text = normalize(raw);
      if (!text) continue;
      for (const [category, re] of TEXT) if (re.test(text)) return { category, evidence };
    }
    return null;
  }

  globalThis.__privacyLedgerDetect = function detect() {
    const forms = [...document.querySelectorAll('form')];
    const scopes = forms.length ? forms : [document];
    const found = new Map();

    for (const scope of scopes) {
      for (const control of scope.querySelectorAll('input, select, textarea')) {
        const type = (control.getAttribute('type') || '').toLowerCase();
        if (SKIP_TYPES.has(type) || control.disabled || control.getClientRects().length === 0) continue;
        const hit = classify(control);
        if (hit && !found.has(hit.category)) found.set(hit.category, hit);
      }
    }
    return { formsFound: forms.length, candidates: [...found.values()] };
  };
})();