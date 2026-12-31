// Generated from src/summary.ts by "npm run build:extension".
import { isTracking } from './trackers.js';













/** The few facts the list of saved scans needs. */
export function summarize(scan      )              {
  return {
    id: scan.id,
    siteDomain: scan.siteDomain,
    startedAt: scan.startedAt,
    status: scan.status,
    outside: scan.contacts.length,
    tracking: scan.contacts.filter((contact) => isTracking(contact.category)).length,
    mismatches: scan.check?.findings.filter((finding) => finding.status === 'possible-mismatch').length ?? null,
  };
}
