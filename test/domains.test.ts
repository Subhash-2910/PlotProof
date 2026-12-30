import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvalidUrlError, parseScanUrl, siteDomain } from '../src/domains.ts';
import { identify } from '../src/trackers.ts';

test('finds the site domain, including Indian endings', () => {
  assert.equal(siteDomain('cdn.shop.example.co.in'), 'example.co.in');
  assert.equal(siteDomain('https://www.example.com/a?b=c'), 'example.com');
  assert.notEqual(siteDomain('alice.github.io'), siteDomain('bob.github.io'));
});

test('accepts an address without https and drops the fragment', () => {
  assert.equal(parseScanUrl(' example.com/shop#top ').href, 'https://example.com/shop');
});

test('refuses local, private and non-web addresses', () => {
  for (const bad of ['', 'localhost:3000', 'http://127.0.0.1', 'http://[::1]/', '192.168.1.1', 'file:///etc/passwd',
    'ftp://example.com', 'https://user:pw@example.com', 'printer.local', 'not a site']) {
    assert.throws(() => parseScanUrl(bad), InvalidUrlError, bad);
  }
});

test('names trackers by the longest matching domain', () => {
  assert.deepEqual(identify('connect.facebook.net'), { company: 'Meta', category: 'advertising' });
  assert.equal(identify('bat.bing.com').company, 'Microsoft');
  assert.equal(identify('www.bing.com').category, 'unknown');
  assert.equal(identify('notfacebook.net').company, null);
});
