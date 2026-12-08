# Privacy Ledger

A Chrome extension that helps you keep track of which websites you registered with, which categories of personal information you gave them, and which consent choices you made. It records categories, never the values you typed.

CIS6550, Final Project (University of Guelph, Fall 2026)

## Why this exists

Accounts pile up. After a data breach notice, most people cannot say what they once shared with a service. Password managers track logins, but nothing tracks disclosures. Privacy Ledger applies the same record-keeping idea to personal information and consent choices.

## Privacy by design

- Drafts store the domain, field labels, filled-field flags and checkbox interaction flags, review edits, and local identifiers for locating the original form. Confirmed history stores categories, observed checkbox interactions, and any manually recorded consent choices.
- Never stores field values (no names, emails, passwords, or birth dates).
- Drafts and confirmed records are encrypted in local browser storage. Local AI processes document text on the device. Users can choose to share a prompt with an external AI or send reviewed event details to a calendar provider.
- Every saved record is created or confirmed by the user.
- Users can view, edit, and delete any record.

## Terms and notices

The review and History show the original agreement wording, linked documents and dated inline text alongside the form record. For recognized English-language consent checkboxes, the receipt shows the first observed state, any user toggle and the last observed state. When Chrome emits a native form submit event, the receipt preserves the wording and states at that event. Missing submission evidence stays marked “Submission not observed,” including abandoned forms and drafts confirmed before submitting. A submit event alone cannot verify server acceptance.

Requirement labels identify a native required checkbox, an accessibility declaration, or explicit required/optional wording. Other agreement controls show “Requirement unclear.” Notices without an associated control appear separately. Ordinary checkboxes retain interaction-only tracking.

External links are saved automatically. **Save document copy** retrieves a dated HTML text, plain text, or PDF copy on request. The fetch omits cookies and the referrer. Chrome may ask you to grant access to the document’s site, and documents behind a login may be unavailable. Cached document copies and agreement observations are encrypted with the receipt. Downloads and readable exports are unencrypted. Inline excerpts are marked when shortened. The detector currently works with native checkboxes and identifiable form-associated notices.

Enable **Settings → Enable local AI for document key takeaways**, then expand **Key takeaways** under a document. Chrome may need to download its model on first use. When available, generated takeaways can be saved with the encrypted document copy. The separate **Summarize policy (AI)** screen also supports the manual copy-and-paste workflow.

In a draft or saved record, open **Reminder to revisit your information** to review the event description and choose a date and time. You can open the event in Google Calendar or Outlook, or download an ICS file.

## Password and lock settings

Create your password once in the setup screen. Setup encrypts existing drafts and confirmed records together and enables automatic capture. Keep the password somewhere safe. To change it later, open **Settings → Change password**, enter your current password, and enter the new one twice. All open ledger views lock after the change. Your drafts and confirmed records open with the new password. There is no recovery key.

After setup, the extension can save a new draft while locked. Each record, form snapshot, and set of pencil edits gets its own AES-256-GCM encryption key and 96-bit nonce. RSA-OAEP-3072 with SHA-256 wraps each data key using the public key. PBKDF2-HMAC-SHA-256 with a random 128-bit salt and 600,000 iterations derives the key that protects the RSA private key. Draft identifiers, revision counters, collection sizes, security settings and key-wrapping parameters remain visible in local storage. Unlock material lives in the browser's memory-backed extension session until lock or browser restart.

In **Settings**, choose 1, 5, 15, or 30 minutes of ledger inactivity, or lock when the last ledger view closes. The default is five minutes. Using a website or receiving background drafts does not reset the idle timer. The toolbar button opens a dedicated ledger window so switching website tabs keeps the view open. **Lock now** locks every view. Enable **Require my password each time I save a record** to verify the password again on manual saves, draft confirmations and confirmed-record edits. It starts off.

**Export readable JSON** creates an unencrypted file after confirmation. Earlier exports and backups made before setup may still contain readable data.

## Scope

| Level | Name | What it does | Status |
|---|---|---|---|
| 1 | Manual recording | The extension detects the current domain. The user records categories and consent choices, then finds, edits, and deletes entries. | Built |
| 2 | Assisted recording | The extension tracks filled fields and which checkboxes you toggled in a local draft. Users review unclear labels and confirm the record. | Built |
| 3 | Policy summaries (optional) | Generate on-device key takeaways or check quotes from a manually pasted AI answer against the policy. | Built |

Minimum deliverable: Levels 1 and 2.

## Record format

Fields are loosely based on the Kantara Consent Receipt specification.

```json
{
  "id": "uuid",
  "domain": "example.com",
  "createdAt": "2026-11-22T14:05:00Z",
  "updatedAt": "2026-11-22T14:05:00Z",
  "categories": ["email address", "date of birth"],
  "consentChoices": [
    { "type": "marketing emails", "choice": "opted out" }
  ],
  "source": "manual",
  "note": ""
}
```

`source` is `manual` or `detected-confirmed`. No field in a record holds a form value.

## Architecture

```
Detector (Level 2)  -->  Review screen (UI)  -->  Storage
  candidates only         user edits + confirms     confirmed records only
```

- The detector passes category candidates to the UI.
- Unfinished drafts are saved locally. Only confirmed records appear in the history export.

## Repository layout

```
privacy-ledger/
  extension/
    manifest.json
    popup/          popup UI, manual recording
    history/        records by website, edit and delete
    review/         review screen for form suggestions
    storage/        validated local storage
    shared/         category lists, record form, styles
    detector/       form category detector
    policy/         local takeaways and manual policy analysis
    vendor/         bundled HTML and PDF parsers and their licenses
  tests/            automated tests (npm test)
  docs/             detector contract and policy analysis design
  evaluation/       sample forms, policies, and evaluation template
  README.md
```

## Install (development)

1. Clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on Developer mode (top right).
4. Click Load unpacked and select the `extension` folder.
5. Pin Privacy Ledger from the puzzle icon in the toolbar. After reloading the extension, refresh any already-open test pages.
6. Create your ledger password when prompted.
7. From the repo root, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory evaluation`. Open `http://127.0.0.1:8000/sample-form-2.html` and fill **Member reference** to try the reminder and editable category. **History** lists unfinished forms, including drafts from closed tabs.

## Team

| Role | Area | Owner |
|---|---|---|
| A | Extension and UI: manual recording, local storage, history, review screen | Mohanad |
| B | Detection and testing: detector, accuracy checks, optional Level 3 trial | TJ |
| C | Evaluation and delivery: checkpoints, tool comparison, user tests, privacy review | Tatsuki |


## Tech

HTML, CSS, JavaScript, Chrome 116+, Manifest V3, Web Crypto, local and session extension storage.

## References

- Kantara Initiative Consent Receipt Specification
- DataReins and McAfee Online Account Cleanup (compared in the report)
- Full reference list in the project report

## License

Project code is licensed under MIT. The bundled parsers have their own licenses in [extension/vendor](extension/vendor).
