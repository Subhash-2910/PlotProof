export type Category =
  | 'advertising'
  | 'analytics'
  | 'engagement'
  | 'tag-manager'
  | 'infrastructure'
  | 'unknown';

/** One request that left the page for an outside domain. Query values are never kept. */
export interface Evidence {
  atMs: number;
  method: string;
  /** Origin and path only. */
  url: string;
  /** Names of the query parameters, without their values. */
  params: string[];
  type: string;
}

export interface Contact {
  domain: string;
  company: string | null;
  category: Category;
  firstAtMs: number;
  requestCount: number;
  /** The first few requests, as proof. */
  evidence: Evidence[];
}

/**
 * ok      - the page loaded and was watched for the full time
 * blocked - the site refused the automated browser
 * blank   - the page loaded but showed almost nothing
 * failed  - the page could not be opened
 */
export type ScanStatus = 'ok' | 'blocked' | 'blank' | 'failed';

/** The site's privacy policy, as we found it or as the person pasted it. */
export interface PolicyPage {
  source: 'found' | 'pasted';
  url: string | null;
  text: string | null;
  /** Why there is no usable text. */
  problem: string | null;
}

export type ClaimKind =
  | 'no-sharing'
  | 'no-tracking'
  | 'no-advertising'
  | 'consent-first'
  | 'no-sale'
  | 'uses-advertising'
  | 'uses-analytics'
  | 'uses-marketing';

/** Something the policy says. The quote is always copied from the policy by our code, never written by an AI. */
export interface Claim {
  kind: ClaimKind;
  /** True when the sentence has exceptions, such as "except as required by law". */
  conditional: boolean;
  quote: string;
}

/**
 * possible-mismatch - what we saw does not seem to fit the policy
 * not-mentioned     - we saw it, and could not find it in the policy
 * unclear           - the policy has exceptions, so a person has to judge
 * consistent        - nothing we saw conflicts with the policy
 * cannot-check      - a browser cannot see this
 */
export type FindingStatus = 'possible-mismatch' | 'not-mentioned' | 'unclear' | 'consistent' | 'cannot-check';

export interface Finding {
  status: FindingStatus;
  title: string;
  detail: string;
  quotes: string[];
  domains: string[];
}

export interface Disclosure {
  domain: string;
  /** named: the company appears in the policy. described: only this kind of use does. */
  status: 'named' | 'described' | 'not-found';
  quote: string | null;
}

export interface PolicyCheck {
  /** Who labelled the sentences: an AI model, or our own word rules. */
  reader: string;
  usedAi: boolean;
  note: string | null;
  claims: Claim[];
  findings: Finding[];
  disclosures: Disclosure[];
}

export interface Scan {
  id: string;
  requestedUrl: string;
  finalUrl: string | null;
  siteDomain: string;
  title: string | null;
  startedAt: string;
  watchedMs: number;
  /** False when the site may remember the visitor, for example a cookie choice made earlier. */
  freshVisit: boolean;
  status: ScanStatus;
  statusReason: string | null;
  firstPartyRequests: number;
  contacts: Contact[];
  policy: PolicyPage | null;
  check: PolicyCheck | null;
}

export type ScanEvent =
  | { type: 'started'; siteDomain: string }
  | { type: 'contact'; contact: Contact }
  | { type: 'reading-policy' }
  | { type: 'finished'; scan: Scan }
  | { type: 'error'; message: string };
