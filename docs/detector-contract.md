# Form detection and review

Chrome loads the detector in the isolated content-script world of matching HTTP and HTTPS documents, including matching frames. A trusted input or change event starts a draft for the control’s form. Controls outside native forms are grouped by their nearest ARIA form or by document. The toolbar’s ledger window can also start a review explicitly after password setup.

Page controls are not recorded. Search boxes and rename boxes are ignored unless they match a real category, and a draft only starts when the page has a recognised category, a checkbox, a terms notice or at least two fields. A lone unrecognised field, such as a rename box in a file manager, does not create a draft.

The detector assigns document-local numeric keys to form and control elements. Each snapshot contains field keys, static labels, inferred categories, control types, and filled-field or checkbox-interaction flags. For text and select controls the detector checks whether an interacted-with control is nonempty. Each detected checkbox carries a toggled flag. A separate evidence object preserves wording, associated documents, and checked states for recognized agreement controls. A user activation counts even when the user later toggles the box back or resets the form. Focus and preselection leave the flag false. Snapshots contain no entered strings, selected option text, file names, URL paths, or query strings. The content script sends changed snapshots to the extension worker.

The worker derives the domain, tab and document identity from the Chrome message sender. It serializes local storage mutations, encrypts each incoming snapshot using the public key and keeps encrypted reviewer edits separately under the drafts key, and updates the toolbar count. Reviewers can edit category names and field selections. Checkbox names are editable. Their observed interaction statuses are read-only. Confirmed records store these observations under checkboxInteractions, separate from manually recorded consentChoices. On upgrade, older pending checkbox answers become unknown interaction statuses. Previously confirmed receipts retain their original data. Confirmation moves it into the records collection in one storage write. Closing the source tab leaves the pending draft available in History.

The review UI locates original fields by document, form, and control key. Each row displays its mapped name or falls back to the website label. The pencil opens a rename box and highlights the original control when available. Suggestions come from built-in names and confirmed records in local history. Browser-managed pages and closed shadow roots are outside the detector’s reach.

## Try a draft

To try consent capture, use the required Terms of Service and Privacy Notice agreement and the optional prechecked promotional email box in the Harbour Books sample. The submit button triggers a demonstration event without sending the form. Confirm the receipt after using the form to include the submission observation.

Serve the evaluation folder over HTTP and open sample-form-2.html. Type a made-up member reference, leave the phone blank, and toggle a checkbox. Choose Review now, rename the reference, then close the website. Finish the draft from History and check the saved categories and checkbox interaction statuses.
