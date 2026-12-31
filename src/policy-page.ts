import type { Browser } from 'playwright-core';
import { parseScanUrl } from './domains.ts';
import type { PolicyPage } from './types.ts';

const MIN_POLICY_TEXT = 400;

/** Picks the link that most looks like the privacy policy, or null. */
export function choosePolicyLink(links: { href: string; text: string }[]): string | null {
  const score = ({ href, text }: { href: string; text: string }) => {
    if (!/^https?:/i.test(href)) return 0;
    if (/\.(pdf|docx?)([?#]|$)/i.test(href)) return 0; // we only read web pages
    if (/(choices|settings|preferences|centre|center)/i.test(text)) return 0;
    if (/privacy\s*(policy|notice|statement)/i.test(text)) return 3;
    if (/privacy[-_ ]*(policy|notice|statement)/i.test(href)) return 2;
    return /privacy/i.test(text) || /privacy/i.test(href) ? 1 : 0;
  };
  let best: string | null = null;
  let bestScore = 0;
  for (const link of links) {
    if (score(link) > bestScore) [best, bestScore] = [link.href, score(link)];
  }
  return best;
}

/** Common addresses to try when the front page has no link, for example because its footer loads only on scrolling. */
export function commonPolicyAddresses(siteUrl: string): string[] {
  return ['/privacy-policy', '/privacy', '/pages/privacy-policy'].map((path) => new URL(path, siteUrl).href);
}

/** Stricter than policyTextProblem, because a guessed address may show the front page or an error page. */
export function isClearlyPolicy(text: string): boolean {
  return (text.match(/\b(privacy|personal (data|information))\b/gi) ?? []).length >= 5;
}

/** Why this text cannot be checked, or null if it looks like an English privacy policy. */
export function policyTextProblem(text: string): string | null {
  if (text.length < MIN_POLICY_TEXT) return 'The policy page had too little text to read.';
  if (!/\b(privacy|personal (data|information))\b/i.test(text)) {
    return 'The text does not look like a privacy policy in English.';
  }
  return null;
}

/** Opens the policy in a separate temporary profile, so its own requests are not counted. */
export async function readPolicyPage(browser: Browser, link: string | null, timeout: number): Promise<PolicyPage> {
  const missing = (url: string | null, problem: string): PolicyPage => ({ source: 'found', url, text: null, problem });
  if (!link) return missing(null, 'We found no link to a privacy policy on this page.');

  let url: URL;
  try {
    url = parseScanUrl(link);
  } catch {
    return missing(null, 'The privacy policy link does not lead to a public web page.');
  }
  const shown = url.origin + url.pathname;
  const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', locale: 'en-IN' });
  try {
    const page = await context.newPage();
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout });
    if (response && !response.ok()) return missing(shown, `The privacy policy could not be opened (HTTP ${response.status()}).`);
    // Some sites fill the page in with JavaScript. Wait until it goes quiet, but not for long.
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    const text = await page.evaluate(extractText);
    const problem = policyTextProblem(text);
    return problem ? missing(shown, problem) : { source: 'found', url: shown, text, problem: null };
  } catch {
    return missing(shown, 'The privacy policy could not be opened.');
  } finally {
    await context.close();
  }
}

/**
 * Runs inside the page. Includes collapsed sections, which innerText would leave out.
 * List items are split by one newline and other blocks by two, so lists can be told apart later.
 */
export function extractText(): string {
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'FOOTER', 'IFRAME', 'SELECT']);
  const inline = new Set(['A', 'ABBR', 'B', 'BDI', 'CITE', 'CODE', 'EM', 'FONT', 'I', 'LABEL', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U']);
  const walk = (node: Node, inList: boolean): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!(node instanceof HTMLElement) || skip.has(node.tagName)) return '';
    if (node.tagName === 'BR') return '\n';
    const nested = inList || node.tagName === 'LI';
    const text = [...node.childNodes].map((child) => walk(child, nested)).join('');
    if (inline.has(node.tagName)) return text;
    if (node.tagName === 'LI') return `\n${text.replace(/\s*\n\s*/g, '\n').trim()}`;
    return nested ? `\n${text}\n` : `\n\n${text}\n\n`;
  };
  return walk(document.body, false)
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 400_000);
}
