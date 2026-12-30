import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Recorder } from '../src/recorder.ts';

const request = (url: string, atMs = 0) => ({ url, atMs, method: 'GET', type: 'script' });

test('separates the site itself from outside domains', () => {
  const recorder = new Recorder('shop.co.in');
  assert.equal(recorder.add(request('https://cdn.shop.co.in/a.js')), null);
  assert.equal(recorder.add(request('data:text/plain,hi')), null);
  assert.equal(recorder.add(request('https://other.co.in/a.js', 5))?.domain, 'other.co.in');
  assert.equal(recorder.add(request('https://www.other.co.in/b.js', 9)), null);
  assert.equal(recorder.firstPartyRequests, 1);
  const [contact, ...rest] = recorder.contacts();
  assert.equal(rest.length, 0);
  assert.equal(contact?.requestCount, 2);
  assert.equal(contact?.firstAtMs, 5);
});

test('keeps parameter names but never their values', () => {
  const recorder = new Recorder('shop.test');
  recorder.add(request('https://ads.test/p?email=priya%40example.com&id=123'));
  const saved = JSON.stringify(recorder.contacts());
  assert.deepEqual(recorder.contacts()[0]?.evidence[0]?.params, ['email', 'id']);
  assert.doesNotMatch(saved, /priya|123/);
});

test('upgrades a vague label when a tracking host appears later', () => {
  const recorder = new Recorder('shop.test');
  recorder.add(request('https://www.bing.com/x'));
  assert.equal(recorder.add(request('https://bat.bing.com/y'))?.category, 'advertising');
  assert.equal(recorder.contacts().length, 1);
});
