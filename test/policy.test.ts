import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createAiReader, type AiReader } from '../src/ai.ts';
import { checkPolicy } from '../src/check.ts';
import { selectRelevant, splitPassages } from '../src/passages.ts';
import { choosePolicyLink, policyTextProblem } from '../src/policy-page.ts';
import { renderReport } from '../src/report.ts';
import { readWithRules } from '../src/rules.ts';
import type { Category, Contact, Scan } from '../src/types.ts';

const contact = (domain: string, company: string | null, category: Category): Contact =>
  ({ domain, company, category, firstAtMs: 5, requestCount: 1, evidence: [] });
const scanWith = (text: string, contacts: Contact[]): Scan => ({
  id: '11111111-2222-3333-4444-555555555555', requestedUrl: 'https://shop.test/', finalUrl: 'https://shop.test/',
  siteDomain: 'shop.test', title: 'Shop', startedAt: '2026-12-30T00:00:00.000Z', watchedMs: 10, freshVisit: true, status: 'ok',
  statusReason: null, firstPartyRequests: 1, contacts, check: null,
  policy: { source: 'found', url: 'https://shop.test/privacy', text, problem: null },
});
const statuses = async (text: string, contacts: Contact[], ai: AiReader | null = null) =>
  Object.fromEntries((await checkPolicy(scanWith(text, contacts), ai))!.findings.map((f) => [f.title, f.status]));
const criteo = contact('criteo.net', 'Criteo', 'advertising');
const kinds = (sentence: string) => readWithRules([sentence]).map((c) => c.kind + (c.conditional ? '?' : ''));

test('chooses the privacy policy link, not the settings link', () => {
  assert.equal(choosePolicyLink([
    { href: 'https://a.test/privacy-settings', text: 'Privacy settings' },
    { href: 'https://a.test/legal', text: 'Privacy Policy' },
    { href: 'mailto:privacy@a.test', text: 'Privacy Policy' },
  ]), 'https://a.test/legal');
  assert.equal(choosePolicyLink([{ href: 'https://a.test/', text: 'Home' }]), null);
});

test('rejects text that is not an English privacy policy', () => {
  assert.match(policyTextProblem('short')!, /too little/);
  assert.match(policyTextProblem('Menu item. '.repeat(60))!, /does not look like/);
  assert.equal(policyTextProblem('Your personal data. '.repeat(40)), null);
});

test('keeps the introducing line with each list item, and stops after the list', () => {
  assert.deepEqual(splitPassages('We will never:\n\nsell your data\nshare it\n\nContact us. Thank you.'), [
    'We will never:', 'We will never: … sell your data', 'We will never: … share it', 'Contact us.', 'Thank you.',
  ]);
});

test('splits before lower-case brand names and frees statements from the list above', () => {
  assert.deepEqual(splitPassages('Read their policies. boAt does not sell data.'), ['Read their policies.', 'boAt does not sell data.']);
  assert.deepEqual(splitPassages('Consent is needed for:\nphotos\nYou can opt out of ads.'), [
    'Consent is needed for:', 'Consent is needed for: … photos', 'You can opt out of ads.',
  ]);
});

test('a list item with its own label stands alone', () => {
  assert.deepEqual(splitPassages('We disclose data when necessary to:\nobey the law\nAnalytics Partners: We share usage data.'), [
    'We disclose data when necessary to:', 'We disclose data when necessary to: … obey the law', 'Analytics Partners: We share usage data.',
  ]);
});

test('sends only relevant sentences and reports what did not fit', () => {
  const { kept, dropped } = selectRelevant(['Our office is in Pune.', 'We use cookies.', 'We share data with partners.'], 20);
  assert.deepEqual(kept, ['We use cookies.']);
  assert.equal(dropped, 1);
});

test('basic rules read common sentences', () => {
  const cases: [string, string[]][] = [
    ['We do not sell your personal data.', ['no-sale']],
    ['We never share your data with third parties.', ['no-sharing']],
    ['We do not share your data with third parties except as required by law.', ['no-sharing?']],
    ['We do not sell or share your data with third parties without your consent.', ['no-sale?', 'no-sharing?']],
    ['We do not use tracking cookies.', ['no-tracking']],
    ['We do not track you.', ['no-tracking']],
    ['We do not use advertising cookies.', ['no-advertising']],
    ['We do not use your data for our own ads.', ['no-advertising']],
    ['Analytics cookies are only set after you give your consent.', ['consent-first', 'uses-analytics']],
    ['We do not use advertising cookies until you accept them.', ['consent-first', 'uses-advertising']],
    ['Where required by law, we only use analytics cookies with your consent.', ['consent-first?', 'uses-analytics']],
    ['We work with advertising partners.', ['uses-advertising']],
    // From real policies: limited promises must never count as absolute ones.
    ['The shop does not disclose your data to third parties for direct marketing purposes if you ask us not to.', ['no-sharing?']],
    ['We do not use Personal Data for interest-based advertising without explicit consent.', ['no-advertising?']],
    ['Please keep your login confidential and do not share it with anyone.', []],
    ['Do not share your password with third parties.', []],
    // Sentences that must not be read as promises.
    ['We do not respond to Do Not Track signals.', []],
    ['We may share your data with third parties.', []],
    ['If you do not agree, please leave the site.', []],
    ['We do not track orders placed by phone.', []],
  ];
  for (const [sentence, expected] of cases) assert.deepEqual(kinds(sentence), expected, sentence);
});

describe('comparing a policy with behaviour', () => {
  test('flags promises that do not fit what was seen', async () => {
    const found = await statuses('We do not use tracking cookies. We never share your data with third parties. We do not sell your data.', [criteo]);
    assert.deepEqual(found, {
      'Says it does not use tracking': 'possible-mismatch',
      'Says it does not share data with third parties': 'possible-mismatch',
      'Contacted, but not found in the policy': 'not-mentioned',
      'Says it does not sell your data': 'cannot-check',
    });
  });

  test('does not flag a site that did nothing, or infrastructure and unknown domains', async () => {
    const quiet = [contact('jsdelivr.net', 'jsDelivr', 'infrastructure'), contact('x.test', null, 'unknown')];
    assert.deepEqual(await statuses('We do not use tracking cookies.', quiet), { 'Says it does not use tracking': 'consistent' });
  });

  test('a promise with exceptions is left for a person to judge', async () => {
    const found = await statuses('We do not share data with third parties except as required by law. We use advertising partners.', [criteo]);
    assert.deepEqual(found, { 'Says it does not share data with third parties': 'unclear' });
  });

  test('a promise about ads is not a promise about analytics', async () => {
    const analytics = contact('mixpanel.com', 'Mixpanel', 'analytics');
    const found = await statuses('We do not use advertising cookies. We use analytics.', [analytics]);
    assert.deepEqual(found, { 'Says it does not use advertising cookies or tools': 'consistent' });
  });

  test('an ordinary visit cannot judge a consent promise', async () => {
    const scan = { ...scanWith('We use advertising cookies only after you give consent.', [criteo]), freshVisit: false };
    assert.deepEqual((await checkPolicy(scan, null))!.findings.map((f) => f.status), ['cannot-check']);
  });

  test('a consent promise about ads covers only advertising domains', async () => {
    const reader: AiReader = {
      name: 'Test', maxChars: 1000,
      read: async ([quote]) => [{ kind: 'consent-first', conditional: false, quote: quote! }],
    };
    const contacts = [criteo, contact('mixpanel.com', 'Mixpanel', 'analytics')];
    const check = await checkPolicy(scanWith('We do not use data for interest-based advertising without explicit consent.', contacts), reader);
    assert.deepEqual(check!.findings[0]!.domains, ['criteo.net']);
  });

  test('a tag manager alone does not break a consent promise', async () => {
    const found = await statuses('Analytics cookies are only used with your consent.', [contact('googletagmanager.com', 'Google', 'tag-manager')]);
    assert.deepEqual(found, { 'Says tracking waits for your consent': 'consistent' });
  });

  test('tells named, described and missing companies apart', async () => {
    const contacts = [criteo, contact('mixpanel.com', 'Mixpanel', 'analytics'), contact('segment.io', 'Segment', 'analytics'), contact('wzrkt.com', 'CleverTap', 'engagement')];
    const check = await checkPolicy(scanWith('We use Criteo. We use analytics tools. We study each market Segment closely.', contacts), null);
    assert.deepEqual(check!.disclosures.map((d) => [d.domain, d.status]), [
      ['criteo.net', 'named'], ['mixpanel.com', 'described'], ['segment.io', 'described'], ['wzrkt.com', 'not-found'],
    ]);
  });

  test('is skipped when the page was blocked or has no policy', async () => {
    const scan = scanWith('We do not use tracking cookies.', [criteo]);
    assert.equal(await checkPolicy({ ...scan, status: 'blocked' }, null), null);
    assert.equal(await checkPolicy({ ...scan, policy: null }, null), null);
  });
});

describe('AI reader', () => {
  const answer = JSON.stringify({ claims: [
    { sentence: 1, kind: 'no-tracking', conditional: false },
    { sentence: 99, kind: 'no-tracking', conditional: false },
    { sentence: 1, kind: 'made-up', conditional: false },
  ] });
  const replies: Record<string, unknown> = {
    ANTHROPIC_API_KEY: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: answer }] },
    GEMINI_API_KEY: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'x', thought: true }, { text: answer }] } }] },
    GROQ_API_KEY: { choices: [{ finish_reason: 'stop', message: { content: answer } }] },
  };

  for (const [keyName, reply] of Object.entries(replies)) {
    test(`reads an answer for ${keyName}, copying quotes from the policy itself`, async () => {
      let sent: { url: string; init: RequestInit } | undefined;
      const reader = createAiReader({ [keyName]: 'secret-key' }, async (url, init) => {
        sent = { url: String(url), init: init! };
        return Response.json(reply);
      })!;
      assert.deepEqual(await reader.read(['No cookies follow you here.']), [
        { kind: 'no-tracking', conditional: false, quote: 'No cookies follow you here.' },
      ]);
      assert.match(sent!.url, /^https:/);
      assert.doesNotMatch(sent!.url + String(sent!.init.body), /secret-key/);
      assert.match(JSON.stringify(sent!.init.headers), /secret-key/);
      assert.match(String(sent!.init.body), /\[1\] No cookies follow you here\./);
    });
  }

  test('is off without a key', () => assert.equal(createAiReader({ GEMINI_API_KEY: ' ' }), null));

  test('falls back to the basic rules when the service fails or gives a cut-off answer', async (t) => {
    t.mock.method(console, 'error', () => {});
    const scan = scanWith('We do not use tracking cookies.', [criteo]);
    for (const reply of [new Response('', { status: 429 }), Response.json({ stop_reason: 'max_tokens', content: [] })]) {
      const check = await checkPolicy(scan, createAiReader({ ANTHROPIC_API_KEY: 'k' }, async () => reply));
      assert.equal(check!.usedAi, false);
      assert.match(check!.note!, /basic reader/);
      assert.equal(check!.findings[0]!.status, 'possible-mismatch');
    }
  });

  test('never reports a use as missing when the word rules can see it', async () => {
    const forgetful: AiReader = { name: 'Test', maxChars: 1000, read: async () => [] };
    assert.deepEqual(await statuses('We work with advertising partners.', [criteo], forgetful), {});
  });
});

test('the report escapes text that came from the website', async () => {
  const scan = scanWith('We do not use tracking cookies <img src=x onerror=alert(1)>.', [criteo]);
  scan.check = await checkPolicy(scan, null);
  const report = renderReport(scan);
  assert.doesNotMatch(report, /<img/);
  assert.match(report, /Possible mismatch/);
  assert.match(report, /criteo\.net/);
});
