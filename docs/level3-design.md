# Level 3 design: AI policy summaries

Level 3 helps a user understand a website's stated data handling through five fixed topics. It never changes saved records.

The extension does not contact any AI service. It prepares a prompt, the user takes it to ChatGPT, and the extension checks the answer that the user pastes back.

## Topics

1. Purposes for data use
2. Shared data recipients
3. Retention after account closure
4. User controls and rights
5. Procedures for making requests

## How it works

1. The user opens a privacy policy and clicks "Summarize policy (AI)" in the Privacy Ledger window.
2. Step 1, policy text: The user clicks "Use text from this page" or pastes the text. The text box shows exactly what will go into the prompt.
3. Step 2, ask ChatGPT: The user clicks "Copy prompt for ChatGPT". The prompt holds fixed rules, the five topics, the reply format and the policy text. The full prompt can be shown before pasting. The user opens ChatGPT and pastes it.
4. For each topic ChatGPT is asked to return a status (`found` or `not_stated`), a short summary, and up to three exact quotes.
5. Step 3, check the answer: The user pastes ChatGPT's answer into the second box and clicks "Check answer". The extension reads the JSON and checks every quote against the policy text. A topic is verified only if all its quotes are found. Otherwise it is shown as not verified.

## Privacy decisions

| Decision | Reason |
|---|---|
| No network request for Level 3. The user copies and pastes the prompt themselves | No API key, no new host permission. The user decides whether and where the text goes |
| Prompt holds only the fixed rules and the policy text | Saved records, form entries and the website name are never included |
| Page text is read only when the user clicks | No automatic reading of pages |
| Nothing is stored | No key, no results and no history, so there is no new stored data |
| Only the existing `scripting` permission is added | Used to read the page text when the user clicks |

## Reliability decisions

- Quotes are required and checked. A summary without a verifiable quote is flagged. This separates statements in the text from AI inventions.
- It is wrapped in `<policy>` tags, tag look-alikes inside it are removed, and the prompt says to ignore instructions in it.
- The pasted answer is untrusted. Only known fields are kept, lengths are capped, and everything is displayed as plain text.

## Evaluation (for the report)

Evaluation uses evaluation/level3-ground-truth-template.csv with the sample policy plus 3 to 5 real policies, repeated 2 or 3 times.

## Known limits

- The AI can miss a topic that the policy does address. The quote check cannot detect a missing answer, only an invented one.
- A verified quote proves the words exist in the text, not that the summary reads them correctly.
- Long policies are cut at 100,000 characters, because chat websites can refuse very long pastes.
- Two extra steps make this slower than an automatic version. A real product could call an AI service directly, but that needs a key or a server run by the team.
- Policy text leaves the browser when the user pastes it into ChatGPT. Policies are public documents, but the user's own ChatGPT settings then apply. A temporary chat avoids saving the conversation if the account offers one.
- Summaries describe what a policy says, not whether the practices are lawful or good.