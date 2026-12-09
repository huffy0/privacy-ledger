(() => {
  const { classify, fieldLabel, skipTypes, isUtilityControl, worthRecording } = globalThis.privacyLedgerFields;
  const account = globalThis.privacyLedgerAccount;
  const sessions = new Map();
  const ids = new WeakMap();
  const touched = new WeakSet();
  const activatedCheckboxes = new WeakSet();
  const lastState = new WeakMap();
  let nextId = 0;

  function id(node) {
    if (!ids.has(node)) ids.set(node, ++nextId);
    return ids.get(node);
  }

  function scopeOf(control) {
    return control.form || control.closest('[role=form]') || document;
  }

  function eligible(control) {
    return control.matches?.('input, select, textarea') && !control.matches(':disabled')
      && !skipTypes.has(control.type) && control.checkVisibility({ visibilityProperty: true }) && control.getClientRects().length > 0 && !isUtilityControl(control);
  }

  function controls(scope) {
    const elements = scope.elements || scope.querySelectorAll('input, select, textarea');
    return Array.from(elements).filter(control => eligible(control) && scopeOf(control) === scope);
  }

  function safeLabel(control, key) {
    const label = fieldLabel(control);
    if (!label || /\S+@\S+|(?:\d[ -]?){9,}/.test(label)) return 'Field ' + key;
    // Keep these content-script limits in sync with storage/validate.js.
    return label.slice(0, control.type === 'checkbox' ? 160 : 40);
  }

  function isFilled(control) {
    if (!touched.has(control) && !control.matches(':-webkit-autofill')) return false;
    if (control.type === 'radio') return control.checked;
    if (control.type === 'file') return Boolean(control.files?.length);
    return control.value.length > 0 || control.validity.badInput;
  }

  function snapshot(elements) {
    return elements.map(control => {
      const key = id(control);
      const label = safeLabel(control, key);
      if (control.type === 'checkbox') return { key, label, checkbox: true, toggled: touched.has(control) };
      return { key, label, category: classify(control)?.category || '', checkbox: false, selected: isFilled(control) };
    });
  }

  const send = (type, scope, more = {}) => chrome.runtime.sendMessage({ type, form: id(scope), ...more });

  let pendingAccount;
  let accountObserver;
  let expiryTimer;
  let scanTimer;
  let lastStage;

  function clearAccount() {
    if (pendingAccount) void send('clearAccount', document, { token: pendingAccount.token }).catch(() => {});
    pendingAccount = null;
    accountObserver?.disconnect();
    clearTimeout(expiryTimer);
    clearTimeout(scanTimer);
  }

  function checkDestination() {
    if (!pendingAccount) return;
    if (Date.now() >= pendingAccount.until) { clearAccount(); return; }
    const scopes = new Set([...document.querySelectorAll('input,select,textarea')].filter(eligible).map(scopeOf));
    const kinds = [...scopes].map(scope => [scope, account.screen(scope, controls(scope))]);
    const signup = kinds.filter(([, kind]) => kind === 'signup');
    if (signup.length === 1 && !kinds.some(([, kind]) => kind === 'combined' || kind === 'login')) {
      capture(signup[0][0], true);
    } else if (!signup.length && kinds.some(([, kind]) => kind === 'login') &&
        !kinds.some(([, kind]) => kind === 'combined')) clearAccount();
  }

  function watchAccount(reply) {
    if (!reply?.ok || !reply.value) return;
    pendingAccount = reply.value;
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(clearAccount, Math.max(0, pendingAccount.until - Date.now()));
    accountObserver ||= new MutationObserver(() => {
      clearTimeout(scanTimer);
      scanTimer = setTimeout(checkDestination, 30);
    });
    accountObserver.observe(document, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['hidden', 'style', 'class', 'autocomplete', 'aria-label'] });
    checkDestination();
  }

  function stageAccount(scope, elements) {
    const category = account.identifier(elements.find(el => touched.has(el) || el.matches(':-webkit-autofill')));
    if (!category || (lastStage?.scope === scope && lastStage.category === category && Date.now() - lastStage.at < 400)) return;
    lastStage = { scope, category, at: Date.now() };
    void send('stageAccount', scope, { category }).then(watchAccount).catch(() => {});
  }

  // A full-page redirect replaces this content script. A client-side transition keeps it alive.
  void send('visitAccount', document).then(watchAccount).catch(() => {});
  function toast(scope, session) {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial!important;position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important';
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('aside');
    box.setAttribute('aria-label', 'Privacy Ledger');
    box.innerHTML = `
      <style>
        aside { box-sizing: border-box; width: min(325px, calc(100vw - 32px)); padding: 0 12px 12px;
          color-scheme: light; color: #000; background: #e8e8e8; border: 1px solid #000;
          box-shadow: 3px 3px #000; font: 14px/1.45 Tahoma, Arial, sans-serif; }
        strong { display: block; margin: 0 -12px; padding: 5px 10px; color: #59F8E8; background: #000; }
        p { margin: 10px 0; }
        button { font: inherit; color: #000; background: #dedede; border: 1px solid #000;
          border-radius: 0; box-shadow: inset 1px 1px #fff, 1px 1px #000; padding: 4px 8px;
          cursor: pointer; margin: 0 6px 4px 0; }
        button:first-of-type, button:hover { background: #59F8E8; }
        button:active { box-shadow: inset 1px 1px #000; }
        button:focus-visible { outline: 2px dashed currentColor; outline-offset: 2px; }
      </style>
      <strong>Privacy Ledger</strong>
      <p role="status">This draft records field names, checkbox interactions, and the observed choices for agreement boxes.</p>`;
    for (const [label, type] of [['Review now','openReview'], ['Delete draft','discard'], ['Later','dismiss']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', async event => {
        if (!event.isTrusted) return;
        try {
          if (type !== 'dismiss') {
            const reply = await send(type, scope);
            if (!reply?.ok) throw Error();
          }
          if (type === 'discard') session.done = true;
          host.remove();
        } catch {
          box.querySelector('p').textContent = 'Could not complete that action. Try again.';
        }
      });
      box.append(button);
    }
    root.append(box);
    document.documentElement.append(host);
    session.toast = host;
  }

  function capture(scope, remind = false, submitted = false) {
    const elements = controls(scope);
    const kind = account.screen(scope, elements);
    if (kind === 'combined') {
      if (submitted) stageAccount(scope, elements);
      return;
    }
    if (kind === 'login') { clearAccount(); return; }
    let session = sessions.get(scope);
    if (session?.done) return;
    if (!session) {
      session = { revision: 0 };
      sessions.set(scope, session);
    }
    if (pendingAccount && (kind === 'signup' || remind || submitted)) {
      if (kind === 'signup' && pendingAccount.until > Date.now()) session.identifier = pendingAccount.category;
      clearAccount();
    }
    let fields = snapshot(elements);
    if (session.identifier) fields = account.includeIdentifier(fields, elements, session.identifier);
    if (!session.submittedAt || submitted) {
      const notices = globalThis.privacyLedgerNotices.collect(scope, elements, touched);
      const fingerprint = JSON.stringify(notices);
      if (session.noticeFingerprint !== fingerprint || submitted) {
        session.noticeFingerprint = fingerprint;
        session.notices = notices;
        session.observedAt = new Date().toISOString();
      }
      if (submitted) session.submittedAt = session.observedAt;
    }
    if (submitted && !session.revision && !session.notices?.length) {
      sessions.delete(scope);
      return;
    }
    if (!session.revision && !worthRecording(fields, session.notices?.length || 0)) return;
    const signature = JSON.stringify([fields, session.noticeFingerprint, session.submittedAt]);
    if ((!fields.length && !session.notices?.length) || signature === session.signature) return;
    const first = session.revision === 0;
    session.signature = signature;
    const revision = ++session.revision;
    return send('capture', scope, { fields, revision, first, notices: session.notices,
      observedAt: session.observedAt, submittedAt: session.submittedAt }).then(reply => {
      if (!reply?.ok) throw Error();
      if (reply.value === false) session.done = true;
      else session.draftId = reply.value;
      if (first && remind && !session.done) toast(scope, session);
    }).catch(() => {
      if (session.revision === revision) {
        session.signature = null;
        if (first) session.revision = 0;
      }
    });
  }

  function onEdit(event) {
    const control = event.target;
    if (!event.isTrusted || !eligible(control)) return;
    if (control.type === 'checkbox') {
      if (!activatedCheckboxes.delete(control)) return;
      touched.add(control);
      capture(scopeOf(control), true);
      return;
    }
    touched.add(control);
    const state = isFilled(control);
    const scope = scopeOf(control);
    if (event.type === 'input' && lastState.get(control) === state && sessions.get(scope)?.signature) return;
    lastState.set(control, state);
    capture(scope, true);
  }

  document.addEventListener('click', event => {
    const control = event.target;
    const button = control.closest?.('button,input[type=submit],[role=button]');
    if (event.isTrusted && button && /\b(continue|next|proceed)\b/i.test(button.getAttribute('aria-label') ||
        (button.tagName === 'INPUT' ? button.value : button.textContent))) {
      const scope = scopeOf(button);
      const elements = controls(scope);
      if (account.screen(scope, elements) === 'combined') stageAccount(scope, elements);
    }
    if (control.type !== 'checkbox') return;
    if (event.isTrusted) {
      activatedCheckboxes.add(control);
      setTimeout(() => activatedCheckboxes.delete(control), 0);
    } else activatedCheckboxes.delete(control);
  }, true);
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Enter' || event.isComposing || !eligible(event.target)) return;
    const scope = scopeOf(event.target);
    const elements = controls(scope);
    if (account.screen(scope, elements) === 'combined') stageAccount(scope, elements);
  }, true);
  document.addEventListener('input', onEdit, true);
  document.addEventListener('change', onEdit, true);
  document.addEventListener('submit', event => {
    if (event.isTrusted && event.target.matches('form')) capture(event.target, false, true);
  }, true);
  document.addEventListener('reset', event => {
    if (sessions.has(event.target)) setTimeout(() => {
      if (!event.defaultPrevented) {
        for (const control of controls(event.target)) {
          if (control.type !== 'checkbox') touched.delete(control);
        }
        capture(event.target);
      }
    }, 0);
  }, true);

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'forms') {
      const scopes = new Set(Array.from(document.querySelectorAll('input,select,textarea')).filter(eligible).map(scopeOf));
      respond([...scopes].filter(scope => !sessions.get(scope)?.done &&
        !['combined','login'].includes(account.screen(scope, controls(scope)))).map(scope => ({
        form: id(scope), label: safeLabel(controls(scope)[0], id(scope))
      })));
      return;
    }
    const scope = [...sessions.keys()].find(scope => id(scope) === message.form);
    if (message.type === 'start') {
      const form = Array.from(document.querySelectorAll('input,select,textarea')).filter(eligible)
        .map(scopeOf).find(node => id(node) === message.form);
      if (!form) { respond(false); return; }
      Promise.resolve(capture(form)).then(() => respond(sessions.get(form)?.draftId || null));
      return true;
    }
    if (!scope || (message.type === 'present' && (!scope.isConnected || sessions.get(scope).done))) {
      respond(false);
      return;
    }
    if (message.type === 'finished') {
      sessions.get(scope).done = true;
      sessions.get(scope).toast?.remove();
    }
    if (message.type === 'highlight') {
      const control = controls(scope).find(control => id(control) === message.key);
      if (!control) { respond(false); return; }
      control.scrollIntoView({ block: 'center', inline: 'nearest' });
      control.animate([{ outline: '4px solid #ffbf00', backgroundColor: '#fff19a' },
        { outline: '4px solid #ffbf00', backgroundColor: '#fff19a', offset: 0.8 },
        { outlineColor: 'transparent' }], { duration: 2300 });
    }
    respond(true);
  });
})();
