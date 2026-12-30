import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { scan } from '../src/scanner.ts';
import type { ScanEvent } from '../src/types.ts';
import { startFakeSite } from './fake-site.ts';

describe('scanning a fake site in Chrome', { concurrency: 3, timeout: 60_000 }, () => {
  let site: Awaited<ReturnType<typeof startFakeSite>>;
  before(async () => { site = await startFakeSite(); });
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

  test('follows a redirect and treats the landing site as the one scanned', async () => {
    const result = await run('http://old.test');
    assert.equal(result.siteDomain, 'shop.test');
    assert.ok(!result.contacts.some((c) => c.domain === 'shop.test'));
  });
});
