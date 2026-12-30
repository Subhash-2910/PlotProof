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
  console.log(`\n${result.siteDomain}: ${result.contacts.length} outside domains contacted before any click.`);
  if (result.statusReason) console.log(`Note: ${result.statusReason}`);
  process.exitCode = result.status === 'ok' ? 0 : 1;
} catch (error) {
  if (!(error instanceof InvalidUrlError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
