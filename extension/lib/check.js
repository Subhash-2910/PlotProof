// Generated from src/check.ts by "npm run build:extension".

import { compare, findDisclosures } from './compare.js';
import { selectRelevant, splitPassages } from './passages.js';
import { readWithRules } from './rules.js';


/** Reads the scan's policy and compares it with what the page did. Null when either half is missing. */
export async function checkPolicy(scan      , ai                 )                              {
  const text = scan.policy?.text;
  if (!text || (scan.status !== 'ok' && scan.status !== 'blank')) return null;

  const passages = splitPassages(text);
  const basic = readWithRules(passages);
  let claims          = basic;
  let usedAi = false;
  let note                = null;

  if (ai) {
    const { kept, dropped } = selectRelevant(passages, ai.maxChars);
    try {
      const read = await ai.read(kept);
      // The AI may miss a sentence. If our word rules saw a use described, count it, so we never say it is missing.
      const extra = basic.filter((claim) => claim.kind.startsWith('uses-') && !read.some(({ kind }) => kind === claim.kind));
      claims = [...read, ...extra];
      usedAi = true;
      if (dropped) note = `The policy was long, so ${dropped} of its ${kept.length + dropped} relevant sentences were not sent to the AI.`;
    } catch (error) {
      console.error('AI reader failed:', error instanceof Error ? error.message : 'unknown error');
      note = `The AI reader did not work, so the basic reader was used. ${error instanceof Error ? error.message : ''}`.trim();
    }
  }

  const disclosures = findDisclosures(scan.contacts, claims, passages);
  return {
    reader: usedAi ? 'DataTrail engine (AI)' : 'DataTrail engine (word rules)',
    usedAi,
    note,
    claims,
    findings: compare(scan.contacts, claims, disclosures, scan.freshVisit),
    disclosures,
  };
}
