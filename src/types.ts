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

export interface Scan {
  id: string;
  requestedUrl: string;
  finalUrl: string | null;
  siteDomain: string;
  title: string | null;
  startedAt: string;
  watchedMs: number;
  status: ScanStatus;
  statusReason: string | null;
  firstPartyRequests: number;
  contacts: Contact[];
}

export type ScanEvent =
  | { type: 'started'; siteDomain: string }
  | { type: 'contact'; contact: Contact }
  | { type: 'finished'; scan: Scan }
  | { type: 'error'; message: string };
