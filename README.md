# DataTrail

**Paste a website. See which outside companies it contacts before you click anything.**

DataTrail opens a page in a temporary Chrome window, watches it for a few seconds and draws every outside domain it contacts on a live map. Select a domain to see the requests that prove it.

The goal is to put this next to the site's own privacy policy and show where the two do not seem to match. That part is not built yet.

## Status

| Part | State |
|---|---|
| Scan a page and record outside domains | Done |
| Name known ad, analytics and marketing domains | Done (small hand-written list) |
| Live map, domain list and proof table | Done |
| Saved scans that can be reopened | Done |
| Read the privacy policy and quote its promises | Not started |
| Compare the promises with what happened | Not started |
| Shareable report | Not started |
| Compare several sites | Not started |

## Run it

You need Node 22.18 or newer and Google Chrome.

```bash
npm install
npm start            # then open http://localhost:4300
```

Or in the terminal: `npm run scan -- example.com`

## How it works

```mermaid
flowchart LR
  A[Web page] -->|address| B[Local server]
  B --> C[Scanner<br/>temporary Chrome profile]
  C -->|every request| D[Recorder<br/>own site or outside?]
  D -->|live events| A
  D --> E[(Saved scan)]
```

- `src/scanner.ts` opens the page and listens to its requests.
- `src/recorder.ts` sorts requests into the site's own and outside domains.
- `src/trackers.ts` names the domains we know.
- `src/server.ts` runs scans and streams results to the page in `public/`.

## What it does not do

- It never clicks, types, submits forms or tries to get past a block. Some sites refuse automated browsers, and DataTrail says so instead of guessing.
- It keeps the names of address parameters but not their values, so saved scans do not hold tracking IDs from the query string.
- A contact shows that a connection was made. It does not prove that personal data was sent or that a rule was broken.
- It cannot see data that a company shares from its own servers.
- One scan is one visit. Results can change with time, place and device.

## Tests

```bash
npm test
npm run typecheck
```

The tests use a pretend shop served from your own computer. Chrome is told to send every address there, so no real website is contacted.
