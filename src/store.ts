import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isTracking } from './trackers.ts';
import type { Scan } from './types.ts';

const ID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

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

/** Saves each scan as one JSON file, so results can be reopened without visiting the site again. */
export class ScanStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  async save(scan: Scan): Promise<void> {
    await mkdir(this.#dir, { recursive: true });
    const file = join(this.#dir, `${scan.id}.json`);
    await writeFile(`${file}.tmp`, JSON.stringify(scan, null, 2));
    await rename(`${file}.tmp`, file); // never leaves a half-written scan behind
  }

  async get(id: string): Promise<Scan | null> {
    if (!ID.test(id)) return null;
    try {
      return JSON.parse(await readFile(join(this.#dir, `${id}.json`), 'utf8')) as Scan;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async list(): Promise<ScanSummary[]> {
    let names: string[];
    try {
      names = await readdir(this.#dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const ids = names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
    const scans = await Promise.all(ids.map((id) => this.get(id).catch(() => null)));
    return scans
      .filter((scan) => scan !== null)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((scan) => ({
        id: scan.id,
        siteDomain: scan.siteDomain,
        startedAt: scan.startedAt,
        status: scan.status,
        outside: scan.contacts.length,
        tracking: scan.contacts.filter((contact) => isTracking(contact.category)).length,
        mismatches: scan.check?.findings.filter((finding) => finding.status === 'possible-mismatch').length ?? null,
      }));
  }
}
