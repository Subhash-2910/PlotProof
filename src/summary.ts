import { isTracking } from './trackers.ts';
import type { Scan } from './types.ts';

export interface ScanSummary {
  id: string;
  siteDomain: string;
  startedAt: string;
  status: Scan['status'];
  outside: number;
  tracking: number;
  /** Null when the policy was not checked. */
  mismatches: number | null;
}

/** The few facts the list of saved scans needs. */
export function summarize(scan: Scan): ScanSummary {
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
