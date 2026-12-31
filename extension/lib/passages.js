// Generated from src/passages.ts by "npm run build:extension".
const MAX_LEAD = 300;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/**
 * Splits a policy into sentences. A list item keeps the line that introduces it,
 * because "We never:" and "sell your data" mean little apart.
 */
export function splitPassages(text        )           {
  const passages           = [];
  let lead                = null;
  let leadUsed = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) {
      if (leadUsed) lead = null;
      continue;
    }
    if (line.endsWith(':') && line.length <= MAX_LEAD) {
      lead = line;
      leadUsed = false;
      passages.push(line);
      continue;
    }
    for (const { segment } of sentences.segment(line)) {
      const sentence = segment.trim();
      if (sentence) passages.push(lead ? `${lead} … ${sentence}` : sentence);
    }
    leadUsed = true;
  }
  return [...new Set(passages)];
}

const RELEVANT =
  /cookie|track|advertis|\bads?\b|analytic|pixel|beacon|consent|opt[- ](in|out)|third[- ]part|partner|\bsell|\bsale\b|\bshar(e|ing)|disclos|marketing|promotional|retarget|profil/i;

/** Keeps the sentences that could matter, up to a size the chosen AI service accepts. */
export function selectRelevant(passages          , maxChars        )                                      {
  const relevant = passages.filter((passage) => RELEVANT.test(passage));
  const kept           = [];
  let size = 0;
  for (const passage of relevant) {
    if (size + passage.length > maxChars) continue;
    kept.push(passage);
    size += passage.length + 8;
  }
  return { kept, dropped: relevant.length - kept.length };
}
