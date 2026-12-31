import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const TEXT = '<p>Welcome to the pretend shop. This page exists only for the DataTrail demo and tests.</p>';

/** A tiny pretend web for the demo and the tests. Company names are used only as example addresses. Pages keyed by "host/path". Every host is made up and is served from this machine. */
const PAGES: Record<string, { status?: number; html?: string; js?: string; location?: string; silent?: 'first' | 'always' }> = {
  'shop.test/': {
    html: `<title>Pretend shop</title>${TEXT}
      <script src="http://cdn.shop.test/own.js"></script>
      <script src="http://ads.test/pixel.js?uid=secret-value"></script>
      <iframe src="http://widget.test/"></iframe>`,
  },
  'cdn.shop.test/own.js': { js: '' },
  'ads.test/pixel.js': { js: `setTimeout(() => fetch('http://stats.test/collect', { method: 'POST', mode: 'no-cors' }), 100)` },
  'stats.test/collect': { js: '' },
  'widget.test/': { html: '<img src="http://nested.test/p.gif">' },
  'nested.test/p.gif': { js: '' },
  'quiet.test/': { html: `<title>Quiet</title>${TEXT}` },
  'greenleaf.test/': {
    html: `<title>Greenleaf</title><h1>Greenleaf, a pretend shop</h1>${TEXT}
      <script src="http://px.ads.linkedin.com/collect?pid=1&url=x"></script>
      <script src="http://static.criteo.net/tag.js"></script>
      <script src="http://cdn.moengage.com/sdk.js?app_id=1"></script>
      <script src="http://cdn.mixpanel.com/track?distinct_id=1&ip=1"></script>
      <script src="http://cdn.jsdelivr.net/lib.js"></script>
      <a href="/account">Privacy settings</a> <a href="/privacy">Privacy Policy</a>`,
  },
  'greenleaf.test/privacy': {
    html: `<title>Privacy</title><script src="http://policy-only.test/x.js"></script><nav>We use advertising partners (menu text to ignore)</nav>
      <h1>Greenleaf privacy policy</h1>
      <p>This policy explains how Greenleaf, a pretend shop, handles your personal data. It exists only to show how DataTrail works.</p>
      <h2>Cookies</h2><p>We only load analytics and advertising cookies after you have given your consent.</p>
      <p>We use Mixpanel to understand how visitors use our shop.</p>
      <details><summary>More</summary><p>We measure traffic with analytics tools.</p></details>
      <h2>Sharing</h2><p>We will never:</p><ul><li>sell your personal data</li><li>share your personal data with third parties</li></ul>
      <p>You can write to us at any time to ask for a copy of your data or to have it removed from our records.</p>`,
  },
  'honestbooks.test/': {
    html: `<title>Honest Books</title><h1>Honest Books, a pretend shop</h1>${TEXT}
      <script src="http://cdn.mixpanel.com/track?distinct_id=1"></script>
      <a href="/privacy-policy">How we use data</a>`,
  },
  'honestbooks.test/privacy-policy': {
    html: `<title>Privacy</title><h1>Privacy policy</h1>
      <p>This policy explains how Honest Books, a pretend shop, handles your personal data. It exists only to show how DataTrail works.</p>
      <p>We use Mixpanel for analytics on every page, from the moment it opens. Mixpanel receives the pages you visit.</p>
      <p>We do not sell your personal data. We do not use advertising cookies. You can write to us to ask for a copy of your data at any time, and we will answer within thirty days.</p>`,
  },
  // Its front page has no policy link, but the policy is at a common address.
  'nolink.test/': { html: `<title>No link</title>${TEXT}` },
  'nolink.test/privacy': {
    html: `<title>Privacy</title><h1>Privacy policy</h1><p>${'This privacy policy covers your personal data. '.repeat(12)}</p><p>We do not use tracking cookies.</p>`,
  },
  // Does not answer the first request, like a stalled connection.
  'stalled.test/': { html: `<title>Stalled</title>${TEXT}`, silent: 'first' },
  // Opens, but waits forever for a script.
  'endless.test/': { html: `<title>Endless</title>${TEXT}<script src="http://static.criteo.net/tag.js"></script><script src="/never.js"></script>` },
  'endless.test/never.js': { js: '', silent: 'always' },
  // Contacts an advertising company only when it remembers an earlier visit.
  'memory.test/': {
    html: `<title>Memory</title>${TEXT}<script>
      if (document.cookie.includes('seen=1')) document.write('<script src="http://static.criteo.net/tag.js"><\\/script>');
      document.cookie = 'seen=1; max-age=9999';
    </script>`,
  },
  'blocked.test/': { status: 403, html: 'Access denied' },
  'blank.test/': { html: '<title>Blank</title>' },
  'old.test/': { status: 302, location: 'http://shop.test/' },
};

export async function startPretendWeb() {
  const asked = new Set<unknown>();
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    const page = PAGES[host + new URL(req.url ?? '/', 'http://x').pathname];
    if (!page) return void res.writeHead(404).end();
    if (page.silent === 'always' || (page.silent === 'first' && !asked.has(page))) return void asked.add(page);
    res.writeHead(page.status ?? 200, {
      'content-type': page.js === undefined ? 'text/html' : 'text/javascript',
      ...(page.location && { location: page.location }),
    });
    res.end(page.html ?? page.js ?? '');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    // Chrome sends every address, whatever its name, to this server. Nothing can reach the internet.
    chromeArgs: [`--host-resolver-rules=MAP * 127.0.0.1:${port}`, '--no-proxy-server'],
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
