import type { Finding, FindingStatus, Scan } from './types.ts';

const STATUS: Record<FindingStatus, string> = {
  'possible-mismatch': 'Possible mismatch',
  'not-mentioned': 'Not found in policy',
  unclear: 'Needs a person to judge',
  consistent: 'No conflict seen',
  'cannot-check': 'Cannot be checked',
};
const DISCLOSURE = { named: 'Company named', described: 'Use described', 'not-found': 'Not found' };

/** Everything from the website or its policy is untrusted text, so every value goes through here. */
const html = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

function finding({ status, title, detail, quotes, domains }: Finding): string {
  return `<article class="${status}">
<p class="status">${STATUS[status]}</p>
<h3>${html(title)}</h3>
${quotes.map((quote) => `<blockquote>${html(quote)}</blockquote>`).join('\n')}
<p>${html(detail)}</p>
${domains.length ? `<p><strong>Domains:</strong> ${domains.map(html).join(', ')}</p>` : ''}
</article>`;
}

export function reportName(scan: Scan): string {
  return `datatrail-${scan.siteDomain.replace(/[^\w.-]/g, '_')}-${scan.startedAt.slice(0, 10)}.html`;
}

/** One self-contained page with no scripts and no outside links, so it can be shared or printed. */
export function renderReport(scan: Scan): string {
  const { check, policy } = scan;
  const found = new Map(check?.disclosures.map((item) => [item.domain, DISCLOSURE[item.status]]));
  const rows = scan.contacts.map((contact) => `<tr>
<td>${html(contact.domain)}</td><td>${html(contact.company ?? 'Unknown')}</td><td>${html(contact.category)}</td>
<td>${seconds(contact.firstAtMs)}</td><td>${contact.requestCount}</td><td>${found.get(contact.domain) ?? ''}</td>
</tr>`).join('\n');
  const proof = scan.contacts.flatMap((contact) => contact.evidence.map((item) => `<tr>
<td>${seconds(item.atMs)}</td><td><code>${html(item.method)} ${html(item.url)}</code></td><td>${html(item.params.join(', '))}</td>
</tr>`)).join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DataTrail report: ${html(scan.siteDomain)}</title>
<style>
body { font: 16px/1.55 system-ui, sans-serif; color: #15211c; max-width: 960px; margin: 40px auto; padding: 0 20px; }
h1 { line-height: 1.2; } h2 { margin-top: 40px; } h3 { margin: 4px 0 8px; }
article { border: 1px solid #ccd4cd; border-radius: 8px; padding: 16px 20px; margin: 14px 0; break-inside: avoid; }
.status { margin: 0; font-weight: 650; color: #55625b; } .possible-mismatch .status { color: #b02c16; } .not-mentioned .status { color: #7d4a08; }
blockquote { margin: 8px 0; padding: 8px 14px; background: #f3f5f1; border-radius: 6px; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; font-size: 14px; } th, td { text-align: left; vertical-align: top; padding: 7px 12px 7px 0; border-top: 1px solid #ccd4cd; overflow-wrap: anywhere; }
dt { color: #55625b; } dd { margin: 0 0 8px; overflow-wrap: anywhere; }
</style></head><body>
<h1>What ${html(scan.siteDomain)} did, and what its privacy policy says</h1>
<dl>
<dt>Page opened</dt><dd>${html(scan.finalUrl ?? scan.requestedUrl)}</dd>
<dt>When</dt><dd>${html(new Date(scan.startedAt).toUTCString())}, watched for ${seconds(scan.watchedMs)}</dd>
<dt>Policy</dt><dd>${html(policy?.url ?? 'No address')}${policy?.source === 'pasted' ? ' (text pasted by the person who ran the scan)' : ''}</dd>
<dt>Policy read by</dt><dd>${html(check?.reader ?? 'Not read')}</dd>
<dt>Visit</dt><dd>${scan.freshVisit ? 'Private visit, as a new visitor' : 'Ordinary visit. The site may have remembered earlier choices.'}</dd>
${scan.statusReason ? `<dt>Warning</dt><dd>${html(scan.statusReason)}</dd>` : ''}
</dl>
<h2>Findings</h2>
${check?.note ? `<p>${html(check.note)}</p>` : ''}
${check ? check.findings.map(finding).join('\n') || '<p>We found no promises to compare in the policy.</p>'
    : `<p>The policy was not compared. ${html(policy?.problem ?? '')}</p>`}
<h2>Outside domains contacted before any click</h2>
${rows ? `<table><thead><tr><th>Domain</th><th>Company</th><th>Mostly used for</th><th>First seen</th><th>Requests</th><th>In the policy</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>None.</p>'}
${proof ? `<h2>First requests to each domain</h2>
<table><thead><tr><th>When</th><th>Request</th><th>Parameter names</th></tr></thead><tbody>${proof}</tbody></table>` : ''}
<h2>How to read this report</h2>
<p>This is one automated visit from one place at one time. A contact shows that a connection was made. It does not prove that personal data was sent, or that a promise or a law was broken. Policy sentences were picked out automatically and can be misread, so check them against the original before relying on them. This is not legal advice.</p>
</body></html>`;
}
