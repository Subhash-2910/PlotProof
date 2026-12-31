import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/server.ts';
import { ScanStore } from '../src/store.ts';
import type { Contact, Scan } from '../src/types.ts';

const contact: Contact = {
  domain: 'ads.test', company: 'Ads', category: 'advertising', firstAtMs: 5, requestCount: 1, evidence: [],
};
const sample: Scan = {
  id: '11111111-2222-3333-4444-555555555555', requestedUrl: 'https://shop.test/', finalUrl: 'https://shop.test/',
  siteDomain: 'shop.test', title: 'Shop', startedAt: '2026-12-30T00:00:00.000Z', watchedMs: 10, freshVisit: true, status: 'ok',
  statusReason: null, firstPartyRequests: 1, contacts: [contact],
  policy: null, check: null,
};

describe('server', () => {
  let dir: string;
  let base: string;
  let release: () => void = () => {};
  let hold = false;
  let app: ReturnType<typeof createApp>;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'datatrail-'));
    app = createApp({
      store: new ScanStore(dir),
      // A stand-in scanner: these tests never open a browser.
      scan: async (_url, { onEvent }) => {
        onEvent?.({ type: 'contact', contact });
        if (!hold) return sample;
        await new Promise<void>((resolve) => { const next = release; release = () => { next(); resolve(); }; });
        return { ...sample, id: randomUUID() };
      },
    });
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  });
  after(async () => {
    app.closeAllConnections();
    app.close();
    await rm(dir, { recursive: true });
  });
  const post = (url: string) => fetch(`${base}/api/scans`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }),
  });

  test('streams a scan, then saves and lists it', async () => {
    assert.deepEqual(await (await fetch(`${base}/api/scans`)).json(), []);
    const { jobId } = await (await post('shop.test')).json() as { jobId: string };
    const stream = await (await fetch(`${base}/api/jobs/${jobId}/events`)).text();
    const types = stream.trim().split('\n\n').map((line) => JSON.parse(line.slice(6)).type);
    assert.deepEqual(types, ['contact', 'finished']);
    assert.deepEqual(await (await fetch(`${base}/api/scans/${sample.id}`)).json(), sample);
    const [summary] = await (await fetch(`${base}/api/scans`)).json() as [{ outside: number; tracking: number }];
    assert.equal(summary.outside, 1);
    assert.equal(summary.tracking, 1);
  });

  test('explains bad addresses and unknown scans', async () => {
    const bad = await post('localhost');
    assert.equal(bad.status, 400);
    assert.match((await bad.json() as { error: string }).error, /public website/);
    assert.equal((await fetch(`${base}/api/scans/..%2f..%2fpackage`)).status, 404);
  });

  test('compares a pasted policy and offers a report', async () => {
    const paste = (id: string, text: string) => fetch(`${base}/api/scans/${id}/policy`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
    });
    await new ScanStore(dir).save(sample);
    assert.equal((await paste(sample.id, 'too short')).status, 400);
    assert.equal((await paste(randomUUID(), 'x')).status, 404);
    const updated = await (await paste(sample.id, 'We do not use tracking cookies. '.padEnd(500, 'This is our privacy policy. '))).json() as Scan;
    assert.equal(updated.policy?.source, 'pasted');
    assert.equal(updated.check?.findings[0]?.status, 'possible-mismatch');

    const report = await fetch(`${base}/api/scans/${sample.id}/report`);
    assert.match(report.headers.get('content-disposition')!, /datatrail-shop\.test-2026-12-30\.html/);
    assert.match(await report.text(), /Possible mismatch/);

    const blocked: Scan = { ...sample, id: randomUUID(), status: 'blocked' };
    await new ScanStore(dir).save(blocked);
    assert.equal((await paste(blocked.id, 'privacy '.repeat(100))).status, 409);
  });

  test('refuses requests that come through another host name', async () => {
    const status = await new Promise((resolve, reject) => {
      request(`${base}/api/scans`, { headers: { host: 'evil.test' } }, (res) => { res.resume(); resolve(res.statusCode); })
        .on('error', reject).end();
    });
    assert.equal(status, 403);
  });

  test('runs at most two scans at once', async () => {
    hold = true;
    const started = [await post('a.test'), await post('b.test')];
    assert.deepEqual(started.map((res) => res.status), [202, 202]);
    assert.equal((await post('c.test')).status, 429);
    hold = false;
    release();
    for (const res of started) {
      const { jobId } = await res.json() as { jobId: string };
      assert.match(await (await fetch(`${base}/api/jobs/${jobId}/events`)).text(), /"finished"/);
    }
  });
});
