# Detector contract (roles A and B)

The detector in `extension/detector/detector.js` finds category candidates. The review screen (role A) shows them. Storage receives only what the user confirms.

## How it runs

1. The user opens the popup on a registration page and clicks **Suggest from this page**.
2. The popup injects `detector/detector.js` into the active tab (`activeTab` and `scripting` permissions only, no host permissions).
3. The popup calls `globalThis.__privacyLedgerDetect()` and reads the result.

## Return shape

```js
{
  formsFound: 1,
  candidates: [
    { category: "Email address", evidence: "input type" },
    { category: "Date of birth", evidence: "label" }
  ]
}
```

- `category`: use a name from `extension/shared/categories.js` where possible. Other names are accepted (max 40 characters) and appear as extra checkboxes.
- `evidence`: short text for the user, for example `label`, `autocomplete`, `field name`.

## Rules

- Never read or return field values. No `.value`, no `FormData`.
- No network calls from the detector.
- Run only on user request, never automatically on page load.
- The review screen drops candidates that look like personal data (an email or a long number), as a safety net.

## For testing

`evaluation/sample-form-1.html` and `sample-form-2.html` are fictional forms with similar fields. Serve them with `python3 -m http.server 8000` from the `evaluation` folder and open `http://localhost:8000/sample-form-1.html`.
