import { siteDomain } from './domains.ts';
import { identify, isTracking } from './trackers.ts';
import type { Contact, Evidence } from './types.ts';

const MAX_EVIDENCE = 5;
const MAX_PARAMS = 30;

export interface SeenRequest {
  url: string;
  method: string;
  type: string;
  atMs: number;
}

/** Sorts requests into first party and outside contacts. Has no browser code, so it is easy to test. */
export class Recorder {
  firstPartyRequests = 0;
  readonly #site: string;
  readonly #contacts = new Map<string, Contact>();

  constructor(site: string) {
    this.#site = site;
  }

  /** Returns the contact when it is new, or when we learn more about who it is. */
  add(request: SeenRequest): Contact | null {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return null;
    }
    if (!/^(https?|wss?):$/.test(url.protocol)) return null; // data:, blob: and so on stay in the browser

    const domain = siteDomain(url.hostname) ?? url.hostname;
    if (domain === this.#site) {
      this.firstPartyRequests++;
      return null;
    }

    const known = identify(url.hostname);
    const evidence: Evidence = {
      atMs: request.atMs,
      method: request.method,
      url: `${url.protocol}//${url.host}${url.pathname}`,
      params: [...new Set(url.searchParams.keys())].slice(0, MAX_PARAMS),
      type: request.type,
    };

    const existing = this.#contacts.get(domain);
    if (!existing) {
      const contact: Contact = {
        domain,
        ...known,
        firstAtMs: request.atMs,
        requestCount: 1,
        evidence: [evidence],
      };
      this.#contacts.set(domain, contact);
      return contact;
    }

    existing.requestCount++;
    if (existing.evidence.length < MAX_EVIDENCE) existing.evidence.push(evidence);
    // "www.bing.com" may come before "bat.bing.com": keep the more telling label.
    if (!isTracking(existing.category) && known.category !== existing.category && known.category !== 'unknown') {
      Object.assign(existing, known);
      return existing;
    }
    return null;
  }

  contacts(): Contact[] {
    return [...this.#contacts.values()].sort((a, b) => a.firstAtMs - b.firstAtMs);
  }
}
