// Generated from src/rules.ts by "npm run build:extension".


// The basic reader: works without an AI key, but only knows common ways of saying things.
const NOT = String.raw`\b(?:do not|does not|don['’]t|doesn['’]t|never|will not|won['’]t)\b`;
const NO_SALE = new RegExp(String.raw`${NOT}[^.;]{0,60}\bsell\b`, 'i');
const NO_SHARING = new RegExp(String.raw`${NOT}[^.;]{0,60}\b(?:share|disclose|pass)\b`, 'i');
const OUTSIDERS = /third[- ]part|anyone|other (companies|parties|organi[sz]ations)|outside/i;
const NO_TRACKING = new RegExp(
  String.raw`${NOT}[^.;]{0,30}(?:\btrack (?:you|users|visitors|customers)\b|\b(?:use|allow|place|set|run)\b[^.;]{0,40}\b(?:track(?:ing|ers)|analytics|third[- ]party (?:cookies|scripts|pixels)))`,
  'i',
);
const NO_ADVERTISING = new RegExp(
  String.raw`${NOT}[^.;]{0,30}\b(?:use|allow|place|set|run|show|display)\b[^.;]{0,40}\b(?:advertising|advertisements|ads|ad cookies)\b`,
  'i',
);
const CONSENT_FIRST =
  /\bonly\b[^.;]{0,80}\b(after|with|if|when|once)\b[^.;]{0,40}\b(consent|accept|agree|opt[- ]?in)|\b(until|unless|before)\b[^.;]{0,30}\b(consent|accept|agree|opt[- ]?in)/i;
const TRACKERS = /cookie|track|analytic|advertis|pixel/i;

const USES                        = [
  ['uses-advertising', /advertis|remarketing|retarget|targeted ads|personali[sz]ed ads|ad (partners|networks)/i],
  ['uses-analytics', /analytics|usage statistics|measure (traffic|usage|visits|performance|audience)/i],
  ['uses-marketing', /push notification|marketing (messages?|communications?|emails?|partners?|platforms?)|promotional|newsletter/i],
];

const REGION = /\b(where|if|as|when) (legally )?required\b|\b(EEA|EU|UK|European|California)\b/i;
const EXCEPTIONS =
  /\b(except|unless|other than|without (your|the user['’]s|obtaining)|for their (own )?|for money|for monetary)\b/i;

export function readWithRules(passages          )          {
  const claims          = [];
  for (const quote of passages) {
    const conditional = REGION.test(quote) || EXCEPTIONS.test(quote);
    const denies              = [];
    if (NO_SALE.test(quote)) denies.push('no-sale');
    if (NO_SHARING.test(quote) && OUTSIDERS.test(quote)) denies.push('no-sharing');
    const consentFirst = CONSENT_FIRST.test(quote) && TRACKERS.test(quote);
    if (NO_TRACKING.test(quote) && !consentFirst) denies.push('no-tracking');
    if (NO_ADVERTISING.test(quote) && !consentFirst) denies.push('no-advertising');

    claims.push(...denies.map((kind) => ({ kind, conditional, quote })));
    if (consentFirst) claims.push({ kind: 'consent-first', conditional: REGION.test(quote), quote });
    if (denies.length) continue;
    for (const [kind, pattern] of USES) {
      if (pattern.test(quote)) claims.push({ kind, conditional: false, quote });
    }
  }
  return claims;
}
