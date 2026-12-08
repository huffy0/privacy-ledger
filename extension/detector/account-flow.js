(() => {
  const { classify, fieldLabel, visibleLabel } = globalThis.privacyLedgerFields;
  const login = /\b(?:log[ -]?(?:in|on)|sign[ -]?in|welcome back|enter your password|verify (?:your identity|it's you))\b/i;
  const signup = /\b(?:sign[ -]?up|regist(?:er|ration)|(?:creat(?:e|ing)|open)\s+(?:(?:a|an|your|new)\s+)*(?:[\w'-]+\s+){0,2}account)\b/i;
  const headings = 'h1,h2,h3,legend,[role=heading]';

  function intent(text) {
    if (login.test(text)) return signup.test(text) ? 'combined' : 'login';
    return signup.test(text) ? 'signup' : '';
  }

  function signals(root, selector) {
    return [...root.querySelectorAll(selector)].filter(el => el.getClientRects().length &&
      (root !== document || !el.closest('form,[role=form],nav,header,footer')))
      .map(el => intent(el.getAttribute('aria-label') || (el.tagName === 'INPUT' ? el.value : el.textContent)))
      .filter(Boolean);
  }

  function screen(scope, elements) {
    const kinds = elements.map(el => classify(el)?.category);
    const credential = kinds.includes('Password');
    const code = elements.some(el => el.autocomplete === 'one-time-code');
    if (!credential && !code && !kinds.some(k => ['Email address','Phone number','Username','First name','Last name','Full name'].includes(k))) return '';
    if (elements.some(el => el.autocomplete === 'new-password' ||
        (el.type === 'password' && /\b(?:new|create|choose|confirm)\b/i.test(fieldLabel(el))))) return 'signup';
    if (elements.some(el => el.autocomplete === 'current-password')) return 'login';

    const local = signals(scope, headings);
    const actions = signals(scope, 'button:not([type=button]):not([type=reset]),input[type=submit]');
    const area = scope.closest?.('dialog,[role=dialog],main,[role=main]') || document;
    const nearby = [...area.querySelectorAll(headings)].filter(el => !el.closest('form,[role=form],nav,header,footer') && el.getClientRects().length);
    const heading = nearby.map(el => intent(el.textContent)).find(Boolean);
    const small = elements.filter(el => !['checkbox','radio'].includes(el.type)).length === 1;
    const kind = local[0] || actions[0] || heading || ((small || credential) && intent(document.title));
    if (kind === 'combined' && !small) return credential ? 'login' : '';
    if (kind) return kind;
    if (small && code) return 'login';
    if (credential && elements.every((el, i) => el.type === 'checkbox' ||
        ['Password','Email address','Username','Phone number'].includes(kinds[i]))) return 'login';
    return '';
  }

  // Only inspect the shape of the submitted identifier. Return a fixed category.
  function identifier(control) {
    if (!control || !['text','email','tel','number'].includes(control.type)) return '';
    const value = control.value.trim();
    if (/^[^\s@]+@[^\s@]+$/.test(value)) return 'Email address';
    if (/^[+\d()\s.-]+$/.test(value) && value.replace(/\D/g,'').length >= 5) return 'Phone number';
    return '';
  }

  function includeIdentifier(fields, elements, category) {
    let match = fields.findIndex(field => field.category === category);
    if (match < 0) {
      match = fields.findIndex((field, i) => field.category === 'Username' &&
        !/\b(user\s?name|handle|screen name)\b/i.test(visibleLabel(elements[i]) || elements[i].placeholder || ''));
    }
    if (match >= 0) {
      fields[match] = { ...fields[match], label: category, category, selected: true };
      // A second unlabeled, unused credential alias is not another signup question.
      return fields.filter((field, i) => field.category !== 'Username' || field.selected ||
        elements[i].autocomplete !== 'username' || visibleLabel(elements[i]) || elements[i].placeholder);
    } else {
      fields.unshift({ key: 0, label: category, category, selected: true, checkbox: false });
    }
    return fields;
  }

  globalThis.privacyLedgerAccount = { screen, identifier, includeIdentifier };
})();
