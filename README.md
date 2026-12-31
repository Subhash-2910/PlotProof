# DataTrail

**Paste a website. We check whether it does what its privacy policy says.**

A privacy policy says "we only track you after you agree". Does the site wait? You cannot search for that answer. Someone has to open the site and look.

DataTrail is a Chrome extension. Click its icon on any website. It opens the site in a private window, records every outside domain it contacts before any click, reads the privacy policy and puts the two side by side.

## Install

1. Download this repository (Code, then Download ZIP) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Open the extension's **Details** and turn on **Allow in Incognito**. Leave **Site access** on **On all sites**.
5. Visit any website and click the DataTrail icon. You may need to pin it from the puzzle-piece menu. The result appears in a side panel, and **Open full results** shows the wide page with the proof, report and comparison.

There is nothing to build and no server to run.

**Why Incognito?** If you accepted cookies on a site last week, it may track you today with your permission. A private window makes you a new visitor, so whatever the site contacts happens before anyone agreed. Without the setting, DataTrail can use an ordinary window, but it will not judge promises about consent.

## What it does

- **Live map.** Every outside domain appears as it is contacted, coloured by what it is mostly used for.
- **Policy against behaviour.** Each promise is quoted next to what the browser saw, with one of five results: possible mismatch, not found in policy, needs a person to judge, no conflict seen, cannot be checked.
- **Proof.** Select any domain to see its first requests, when they happened and the names of the parameters they carried.
- **Report.** Download one self-contained page to share or print.
- **Compare sites.** Put two to four scans side by side and see which companies were contacted by more than one of them.
- **Paste a policy.** If the policy cannot be found or opened, paste its text instead.

## Better policy reading with AI (optional)

Without a key, DataTrail uses basic word rules that know common English phrasing. With a key, an AI model labels the sentences, which should cope better with unusual wording. Add a Claude, Gemini or Groq key in the extension's **Settings**. It is stored in your Chrome profile without encryption and sent only to that service.

Only sentences from the public policy are sent to the AI service. The list of domains is not.

## How it works

```mermaid
flowchart TD
  U[Click the icon] --> S[Scanner: private window]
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
| `extension/scan-window.js` | Opens the private window and watches its requests |
| `extension/backend.js` | Saves scans and connects the page to the scanner |
| `src/recorder.ts`, `src/trackers.ts` | Sort requests and name known domains |
| `src/policy-page.ts`, `src/passages.ts` | Find the policy and split it into sentences |
| `src/ai.ts`, `src/rules.ts` | Label sentences with AI or word rules |
| `src/compare.ts` | Compare promises with behaviour |
| `public/` | The page with the map, findings and comparison |
| `src/report.ts` | The downloadable report |

The rules are written in TypeScript in `src/`. `npm run build:extension` copies them, and the page, into `extension/` as JavaScript. A test fails if that copy is out of date.

## Permissions

- **Access to all websites** and **web requests**: needed to open any site you choose and see who it contacts. While scanning, DataTrail watches only the one tab it opened. It does not follow your normal browsing.
- **Side panel**: shows the result next to the site.
- **Storage**: scans and settings stay in your Chrome profile. You can delete all scans in Settings.
- Clicking the icon opens the site's front page. The rest of the address you were on is not used.

## Limits

- It never clicks, types, submits forms or tries to get past a block. If a site refuses the visit, DataTrail says so.
- Requests made by a site's background service worker are not counted.
- A contact shows that a connection was made. It does not prove that personal data was sent, or that a promise or a law was broken.
- It cannot see what a company does with data on its own servers, so "we do not sell your data" is always marked as something it cannot check.
- If the front page has no policy link, it tries three common addresses, such as `/privacy-policy`.
- It reads English policies on ordinary web pages. It does not open PDFs or a separate cookie policy.
- Known domains come from a small hand-written list. Others are shown as "not in our list" and are not judged.
- One scan is one visit. Results can change with time, place and device.
- Parameter values are never saved, only their names.

## Development

You need Node 22.18 or newer and Google Chrome.

```bash
npm install
npm test
npm run typecheck
npm run build:extension   # after changing src/ or public/
```

The tests load the real extension into a temporary Chrome and visit made-up websites served from your own computer. AI services are replaced by stand-in answers, so no real website is contacted and no key is needed.

The same checks also run without the extension, as a local app: `npm start`, then open http://localhost:4300, or `npm run scan -- example.com` in the terminal. The app reads its AI key from `.env` (see `.env.example`).
