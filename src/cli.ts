import { createAiReader } from './ai.ts';
import { checkPolicy } from './check.ts';
import { InvalidUrlError } from './domains.ts';
import { scan } from './scanner.ts';

const url = process.argv[2];
if (!url) {
  console.error('Usage: npm run scan -- <website>');
  process.exit(2);
}

try {
  const result = await scan(url, {
    onEvent(event) {
      if (event.type !== 'contact') return;
      const { firstAtMs, domain, company, category } = event.contact;
      console.log(`${String(firstAtMs).padStart(6)} ms  ${domain.padEnd(32)} ${company ?? 'Unknown'} (${category})`);
    },
  });
  const opened = result.status === 'ok' || result.status === 'blank' || result.contacts.length > 0;
  console.log(opened
    ? `\n${result.siteDomain}: ${result.contacts.length} outside domains contacted before any click.`
    : `\nCould not scan ${result.siteDomain}.`);
  const check = await checkPolicy(result, createAiReader(process.env));
  if (result.policy?.problem) console.log(`Policy: ${result.policy.problem}`);
  if (check) {
    console.log(`\nPolicy read by: ${check.reader}`);
    for (const { status, title, detail, quotes, domains } of check.findings) {
      console.log(`\n[${status}] ${title}\n  ${detail}`);
      if (quotes[0]) console.log(`  Policy: "${quotes[0]}"`);
      if (domains.length) console.log(`  Seen: ${domains.join(', ')}`);
    }
  }
  if (result.statusReason) console.log(`Note: ${result.statusReason}`);
  process.exitCode = result.status === 'ok' ? 0 : 1;
} catch (error) {
  if (!(error instanceof InvalidUrlError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
