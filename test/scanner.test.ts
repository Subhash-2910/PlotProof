import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { checkPolicy } from '../src/check.ts';
import { scan } from '../src/scanner.ts';
import type { ScanEvent } from '../src/types.ts';
import { startPretendWeb } from '../demo/pretend-web.ts';

describe('scanning a fake site in Chrome', { concurrency: 3, timeout: 60_000 }, () => {
  let site: Awaited<ReturnType<typeof startPretendWeb>>;
  before(async () => { site = await startPretendWeb(); });
  after(() => site.close());
  const run = (url: string, onEvent?: (event: ScanEvent) => void) =>
    scan(url, { watchMs: 800, chromeArgs: site.chromeArgs, onEvent });

  test('finds exactly the outside domains, including delayed and nested ones', async () => {
    const events: ScanEvent[] = [];
    const result = await run('http://shop.test', (event) => events.push(event));
    assert.equal(result.status, 'ok');
    assert.equal(result.title, 'Pretend shop');
    assert.deepEqual(result.contacts.map((c) => c.domain).sort(), ['ads.test', 'nested.test', 'stats.test', 'widget.test']);
    assert.ok(result.firstPartyRequests >= 2);
    assert.doesNotMatch(JSON.stringify(result), /secret-value/);
    assert.equal(events[0]?.type, 'started');
    assert.equal(events.filter((event) => event.type === 'contact').length, 4);
    assert.equal(events.at(-1)?.type, 'finished');
  });

  test('reports nothing for a site that contacts nobody', async () => {
    const result = await run('http://quiet.test');
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.contacts, []);
  });

  test('says when a site blocked us or showed nothing', async () => {
    const [blocked, blank] = await Promise.all([run('http://blocked.test'), run('http://blank.test')]);
    assert.equal(blocked.status, 'blocked');
    assert.equal(blank.status, 'blank');
  });

  test('reads the linked policy without counting what the policy page contacts', async () => {
    const events: string[] = [];
    const result = await run('http://greenleaf.test', (event) => events.push(event.type));
    assert.deepEqual(result.contacts.map((c) => c.domain).sort(), ['criteo.net', 'jsdelivr.net', 'linkedin.com', 'mixpanel.com', 'moengage.com']);
    assert.equal(result.policy?.url, 'http://greenleaf.test/privacy');
    assert.doesNotMatch(result.policy!.text!, /menu text/);
    assert.match(result.policy!.text!, /We measure traffic/); // inside a collapsed section
    assert.ok(events.includes('reading-policy'));

    const check = await checkPolicy(result, null);
    assert.deepEqual(check!.findings.map((f) => f.status), ['possible-mismatch', 'possible-mismatch', 'not-mentioned', 'cannot-check']);
    assert.deepEqual(check!.findings[1]!.quotes, ['We will never: … share your personal data with third parties']);
    assert.deepEqual(check!.findings[2]!.domains, ['moengage.com']);
  });

  test('finds no mismatch for a site that is open about its analytics', async () => {
    const check = await checkPolicy(await run('http://honestbooks.test'), null);
    assert.ok(!check!.findings.some((f) => f.status === 'possible-mismatch' || f.status === 'not-mentioned'));
  });

  test('tries common addresses when the front page has no link', async () => {
    assert.equal((await run('http://nolink.test')).policy?.url, 'http://nolink.test/privacy');
  });

  test('says so when there is no policy link', async () => {
    const result = await run('http://quiet.test');
    assert.match(result.policy!.problem!, /no link/);
  });

  test('follows a redirect and treats the landing site as the one scanned', async () => {
    const result = await run('http://old.test');
    assert.equal(result.siteDomain, 'shop.test');
    assert.ok(!result.contacts.some((c) => c.domain === 'shop.test'));
  });
});
