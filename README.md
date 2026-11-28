# Privacy Ledger

A Chrome extension that helps you keep track of which websites you registered with, which categories of personal information you gave them, and which consent choices you made. It records categories, never the values you typed.

CIS6550, Final Project (University of Guelph, Fall 2026)

## Why this exists

Accounts pile up. After a data breach notice, most people cannot say what they once shared with a service. Password managers track logins, but nothing tracks disclosures. Privacy Ledger applies the same record-keeping idea to personal information and consent choices.

## Privacy by design

- Stores website domain, data categories, consent choices, and timestamps only.
- Never stores field values (no names, emails, passwords, or birth dates).
- All data stays in local browser storage. Nothing is sent to a server.
- Every saved record is created or confirmed by the user.
- Users can view, edit, and delete any record.

## Scope

| Level | Name | What it does | Status |
|---|---|---|---|
| 1 | Manual recording | The extension detects the current domain. The user records categories and consent choices, then finds, edits, and deletes entries. | Built |
| 2 | Assisted recording | On request, the extension suggests categories from a registration form. The user corrects and confirms them before saving. | Built (placeholder detector) |
| 3 | Policy summaries (optional) | Explore AI summaries of selected privacy policy topics. Decision on Dec 1. | Undecided |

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
- Storage accepts only records the user has confirmed.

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
  tests/            storage unit tests (npm test)
  docs/             detector contract
  evaluation/       fictional test forms, results
  README.md
```

## Install (development)

1. Clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on Developer mode (top right).
4. Click Load unpacked and select the `extension` folder.
5. Pin Privacy Ledger from the puzzle icon in the toolbar.

## Team

| Role | Area | Owner |
|---|---|---|
| A | Extension and UI: manual recording, local storage, history, review screen | Mohanad |
| B | Detection and testing: detector, accuracy checks, optional Level 3 trial | TJ |
| C | Evaluation and delivery: checkpoints, tool comparison, user tests, privacy review | Tatsuki |


## Tech

HTML, CSS, JavaScript, Chrome extension APIs (Manifest V3), `chrome.storage.local`.

## References

- Kantara Initiative Consent Receipt Specification
- DataReins and McAfee Online Account Cleanup (compared in the report)
- Full reference list in the project report

## License

MIT
