// Generated from src/domains.ts by "npm run build:extension".
import { getDomain, parse } from './tldts.js';

// Treat shared hosts such as github.io as separate owners per subdomain.
const OPTIONS = { allowPrivateDomains: true };

export class InvalidUrlError extends Error {}

/** The registrable domain ("cdn.shop.co.in" -> "shop.co.in"), or null if there is none. */
export function siteDomain(urlOrHost        )                {
  return getDomain(urlOrHost, OPTIONS);
}

/** Turns what a person typed into a URL that is safe to scan, or throws InvalidUrlError. */
export function parseScanUrl(input        )      {
  const text = input.trim();
  if (!text) throw new InvalidUrlError('Enter a website address.');

  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text);
  let url     ;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    throw new InvalidUrlError('That is not a valid website address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidUrlError('Only http and https addresses can be scanned.');
  }
  if (url.username || url.password) {
    throw new InvalidUrlError('Remove the username and password from the address.');
  }
  // Rejects IP addresses, "localhost" and other names that only mean something on this machine.
  const { isIp, domain } = parse(url.hostname, OPTIONS);
  if (isIp || !domain || /\.(local|localhost|internal)$/i.test(url.hostname)) {
    throw new InvalidUrlError('Enter a public website, such as example.com.');
  }
  url.hash = '';
  return url;
}
