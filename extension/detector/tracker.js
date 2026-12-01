(() => {
  const { classify, fieldLabel, skipTypes } = globalThis.privacyLedgerFields;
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
      && !skipTypes.has(control.type) && control.getClientRects().length > 0;
  }

  function controls(scope) {
    const elements = scope.elements || scope.querySelectorAll('input, select, textarea');
    return Array.from(elements).filter(control => eligible(control) && scopeOf(control) === scope);
  }

  function safeLabel(control, key) {
    const label = fieldLabel(control);
    if (!label || /\S+@\S+|(?:\d[ -]?){9,}/.test(label)) return 'Field ' + key;
    return label.slice(0, 40);
  }

  function isFilled(control) {
    if (!touched.has(control) && !control.matches(':-webkit-autofill')) return false;
    if (control.type === 'radio') return control.checked;
    if (control.type === 'file') return Boolean(control.files?.length);
    // Only the nonempty flag leaves this function.
    return control.value.length > 0 || control.validity.badInput;
  }

  function snapshot(scope) {
    return controls(scope).map(control => {
      const key = id(control);
      const label = safeLabel(control, key);
      if (control.type === 'checkbox') return { key, label, checkbox: true, toggled: touched.has(control) };
      return { key, label, category: classify(control)?.category || '', checkbox: false, selected: isFilled(control) };
    });
  }

  const send = (type, scope, more = {}) => chrome.runtime.sendMessage({ type, form: id(scope), ...more });

  function toast(scope, session) {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial!important;position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important';
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('aside');
    box.setAttribute('aria-label', 'Privacy Ledger');
    box.innerHTML = '<style>aside{box-sizing:border-box;width:min(325px,88vw);background:white;color:#17273c;border:1px solid #bcc7d5;border-radius:10px;padding:14px;box-shadow:0 3px 20px #0003;font:14px/1.45 system-ui}p{margin:5px 0 12px}button{cursor:pointer;margin-right:7px;padding:5px 8px}button:first-of-type{background:#264e87;color:white;border:1px solid #264e87;border-radius:4px}</style><strong>Privacy Ledger</strong><p role="status">This draft lists the form’s field names and shows which checkboxes you toggled.</p>';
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

  function capture(scope, remind = false) {
    let session = sessions.get(scope);
    if (session?.done) return;
    if (!session) {
      session = { revision: 0 };
      sessions.set(scope, session);
    }
    const fields = snapshot(scope);
    const signature = JSON.stringify(fields);
    if (!fields.length || signature === session.signature) return;
    const first = session.revision === 0;
    session.signature = signature;
    const revision = ++session.revision;
    return send('capture', scope, { fields, revision, first }).then(reply => {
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
    // A second character rarely changes what the review needs to display.
    if (event.type === 'input' && lastState.get(control) === state && sessions.get(scope)?.signature) return;
    lastState.set(control, state);
    capture(scope, true);
  }
  // Native mouse, keyboard and label activation dispatch a click followed by input/change.
  // Scripts can call click() and cause a browser-generated change event too.
  document.addEventListener('click', event => {
    const control = event.target;
    if (control.type !== 'checkbox') return;
    if (event.isTrusted) {
      activatedCheckboxes.add(control);
      setTimeout(() => activatedCheckboxes.delete(control), 0);
    } else activatedCheckboxes.delete(control);
  }, true);
  document.addEventListener('input', onEdit, true);
  document.addEventListener('change', onEdit, true);
  document.addEventListener('submit', event => {
    if (sessions.has(event.target)) capture(event.target);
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
      respond([...scopes].filter(scope => !sessions.get(scope)?.done).map(scope => ({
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
