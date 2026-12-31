import { isTracking } from './trackers.ts';
import type { Category, Claim, ClaimKind, Contact, Disclosure, Finding, FindingStatus } from './types.ts';

// Other names a policy may use. Names that are also ordinary words need a longer form.
const NAMES: Record<string, RegExp> = {
  Meta: /\b(Meta|Facebook|Instagram)\b/,
  Google: /\b(Google|DoubleClick)\b/,
  Microsoft: /\b(Microsoft|Bing)\b/,
  X: /\b(Twitter|X Corp|X Ads)\b/,
  Snap: /\b(Snap Inc|Snapchat)\b/,
  Amazon: /\b(Amazon|AWS)\b/,
  Segment: /\b(Twilio Segment|Segment\.(io|com))\b/,
  Unruly: /\b(Unruly|Nexxen|RhythmOne)\b/,
  Colombia: /\b(Colombia Online|Times Internet|clmbtech)\b/,
  Branch: /\b(Branch Metrics|branch\.io)\b/i,
  Amplitude: /\bAmplitude\b/,
  Sentry: /\bSentry\b/,
};

const DESCRIBED_BY: Partial<Record<Category, ClaimKind[]>> = {
  advertising: ['uses-advertising'],
  analytics: ['uses-analytics'],
  engagement: ['uses-marketing'],
  'tag-manager': ['uses-analytics', 'uses-advertising'],
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Looks for each tracking domain in the policy: by company name first, then by the kind of use. */
export function findDisclosures(contacts: Contact[], claims: Claim[], passages: string[]): Disclosure[] {
  return contacts.filter((contact) => isTracking(contact.category)).map(({ domain, company, category }) => {
    const name = company && (NAMES[company] ?? new RegExp(String.raw`\b${escape(company)}\b`, 'i'));
    const mentions = passages.filter((passage) => (name && name.test(passage)) || passage.toLowerCase().includes(domain));
    if (mentions.length) {
      const best = mentions.find((passage) => /cookie|analytic|advertis|track|market|pixel/i.test(passage));
      return { domain, status: 'named', quote: best ?? mentions[0]! };
    }
    const described = claims.find((claim) => DESCRIBED_BY[category]?.includes(claim.kind));
    return { domain, status: described ? 'described' : 'not-found', quote: described?.quote ?? null };
  });
}

/**
 * Sets what the policy says against what the browser saw. These are fixed rules with no AI,
 * so the same scan and the same claims always give the same result.
 */
export function compare(contacts: Contact[], claims: Claim[], disclosures: Disclosure[], freshVisit = true): Finding[] {
  const findings: Finding[] = [];
  const list = (...categories: Category[]) =>
    contacts.filter((contact) => categories.includes(contact.category)).map((contact) => contact.domain);
  const count = (domains: string[]) => (domains.length === 1 ? '1 domain' : `${domains.length} domains`);

  /** Adds one finding for a kind of promise. Promises without exceptions are quoted first. */
  const judge = (kind: ClaimKind, domains: string[], title: string, saw: string) => {
    const said = claims.filter((claim) => claim.kind === kind).sort((a, b) => Number(a.conditional) - Number(b.conditional));
    if (!said.length) return;
    let status: FindingStatus = 'consistent';
    let detail = 'We saw nothing on this page that conflicts with this.';
    if (domains.length) {
      status = said[0]!.conditional ? 'unclear' : 'possible-mismatch';
      detail = said[0]!.conditional ? `${saw} The policy has exceptions, so this may be allowed.` : saw;
    }
    findings.push({ status, title, detail, quotes: said.slice(0, 3).map((claim) => claim.quote), domains });
  };

  const active = list('advertising', 'analytics', 'engagement');
  const tracking = list('advertising', 'analytics', 'engagement', 'tag-manager');
  const ads = list('advertising');
  judge('no-tracking', tracking, 'Says it does not use tracking',
    `The page contacted ${count(tracking)} mostly used for ads, analytics or marketing.`);
  judge('no-advertising', ads, 'Says it does not use advertising cookies or tools',
    `The page contacted ${count(ads)} used for advertising.`);
  if (freshVisit) {
    const said = claims.filter((claim) => claim.kind === 'consent-first');
    const onlyAds = said.every(({ quote }) => /advertis|\bads?\b/i.test(quote) && !/cookie|track|analytic/i.test(quote));
    if (onlyAds) {
      judge('consent-first', ads, 'Says advertising waits for your consent',
        `The page contacted ${count(ads)} used for advertising before anything was clicked. We cannot see whether personal data was included.`);
    } else {
      judge('consent-first', active, 'Says tracking waits for your consent',
        `The page contacted ${count(active)} used for ads, analytics or marketing before anything was clicked.`);
    }
  } else {
    const said = claims.filter((claim) => claim.kind === 'consent-first');
    if (said.length) {
      findings.push({
        status: 'cannot-check',
        title: 'Says tracking waits for your consent',
        detail: 'This was not a private visit, so you may have accepted cookies on this site before.',
        quotes: said.slice(0, 3).map((claim) => claim.quote),
        domains: active,
      });
    }
  }
  judge('no-sharing', ads, 'Says it does not share data with third parties',
    `The page contacted ${count(ads)} used for advertising. We cannot see whether personal data was included.`);

  const missing = disclosures.filter((disclosure) => disclosure.status === 'not-found').map(({ domain }) => domain);
  if (missing.length) {
    findings.push({
      status: 'not-mentioned',
      title: 'Contacted, but not found in the policy',
      detail: 'We found neither the company nor this kind of use in the policy text. It may be described in other words, or in a separate cookie policy.',
      quotes: [],
      domains: missing,
    });
  }

  const sale = claims.filter((claim) => claim.kind === 'no-sale');
  if (sale.length) {
    findings.push({
      status: 'cannot-check',
      title: 'Says it does not sell your data',
      detail: 'A browser cannot see what a company does with data afterwards.',
      quotes: sale.slice(0, 3).map((claim) => claim.quote),
      domains: [],
    });
  }

  const order: FindingStatus[] = ['possible-mismatch', 'not-mentioned', 'unclear', 'consistent', 'cannot-check'];
  return findings.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}
