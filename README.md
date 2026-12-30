# DataTrail

**Paste a website. We check whether it does what its privacy policy says.**

A privacy policy says "we only track you after you agree". Does the site wait? You cannot search for that answer. Someone has to open the site and look.

DataTrail opens the page in a temporary Chrome window, records every outside domain it contacts before any click, reads the privacy policy and puts the two side by side.

## Try it in one minute

You need Node 22.18 or newer and Google Chrome.

```bash
npm install
npm run demo         # then open http://localhost:4300
```

The demo runs the real scanner on made-up websites served from your own computer. Nothing goes to the internet. Scan `greenleaf.test`, then `honestbooks.test`, then compare them.

To scan real websites:

```bash
npm start            # then open http://localhost:4300
npm run scan -- example.com     # or in the terminal
```

## What it does

- **Live map.** Every outside domain appears as it is contacted, coloured by what it is mostly used for.
- **Policy against behaviour.** Each promise is quoted next to what the browser saw, with one of five results: possible mismatch, not found in policy, needs a person to judge, no conflict seen, cannot be checked.
- **Proof.** Select any domain to see its first requests, when they happened and the names of the parameters they carried.
- **Report.** Download one self-contained page to share or print.
- **Compare sites.** Put two to four scans side by side and see which companies were contacted by more than one of them.
- **Paste a policy.** If the policy cannot be found or opened, paste its text instead.

## Better policy reading with AI (optional)

Without a key, DataTrail uses basic word rules that know common English phrasing. With a key, an AI model labels the sentences, which copes better with unusual wording.

```bash
cp .env.example .env   # then fill in one key: Claude, Gemini or Groq
```

Only sentences from the public policy are sent to the AI service. The list of domains is not.

## How it works

```mermaid
flowchart TD
  U[Website address] --> S[Scanner: temporary Chrome profile]
  S -->|every request| R[Recorder: own site or outside?]
  S -->|privacy policy link| P[Policy text, split into numbered sentences]
  P --> L[Label sentences: AI model or word rules]
  R --> C[Compare with fixed rules]
  L -->|sentence number and label| C
  C --> F[Findings, map, report]
```

Three decisions make the result easier to trust:

1. **The AI cannot invent a quote.** It returns only a sentence number and a label. Our code copies the quote from the policy.
2. **The AI does not decide the result.** Fixed rules in `src/compare.ts` do, so the same labels and the same scan always give the same findings.
3. **Doubt lowers the result.** A promise with exceptions becomes "needs a person to judge". A blocked page is never shown as clean.

| File | Job |
|---|---|
| `src/scanner.ts` | Opens the page and records requests |
| `src/recorder.ts`, `src/trackers.ts` | Sort requests and name known domains |
| `src/policy-page.ts`, `src/passages.ts` | Find the policy and split it into sentences |
| `src/ai.ts`, `src/rules.ts` | Label sentences with AI or word rules |
| `src/compare.ts` | Compare promises with behaviour |
| `src/server.ts`, `public/` | Local server and the page |
| `src/report.ts` | The downloadable report |

## Limits

- It never clicks, types, submits forms or tries to get past a block. Some sites refuse automated browsers, and DataTrail says so.
- A contact shows that a connection was made. It does not prove that personal data was sent, or that a promise or a law was broken.
- It cannot see what a company does with data on its own servers, so "we do not sell your data" is always marked as something it cannot check.
- It reads English policies on ordinary web pages. It does not open PDFs or a separate cookie policy.
- Known domains come from a small hand-written list. Others are shown as "not in our list" and are not judged.
- One scan is one visit. Results can change with time, place and device.
- Parameter values are never saved, only their names. The server answers only to your own computer.

## Tests

```bash
npm test
npm run typecheck
```

The tests use the same made-up websites as the demo, with stand-in answers for the AI services, so they contact no real website and need no key.
