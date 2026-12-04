import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RunSummary } from '@shared/types';

export const HISTORY_LIMIT = 100;

/** Run summaries in one JSON file (the app's userData folder), newest last. */
export class HistoryStore {
  constructor(
    private readonly file: string,
    private readonly limit = HISTORY_LIMIT,
  ) {}

  list(): RunSummary[] {
    if (!existsSync(this.file)) return [];
    try {
      const data: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      return Array.isArray(data) ? (data as RunSummary[]) : [];
    } catch {
      // A damaged file must not stop the app; the next run starts a new history.
      return [];
    }
  }

  add(run: RunSummary): RunSummary[] {
    const runs = [...this.list(), run].slice(-this.limit);
    this.write(runs);
    return runs;
  }

  clear(): void {
    this.write([]);
  }

  private write(runs: RunSummary[]): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(runs, null, 2));
    renameSync(tmp, this.file);
  }
}
