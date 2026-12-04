import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkTestDatabaseUrl } from '@shared/database';
import type { AppSettings } from '@shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  showLogsOnStart: true,
  showResultsOnFinish: true,
  testDatabaseUrl: '',
  testinyProject: '',
  testinyAutoUpload: false,
};

/** Keeps only known keys with values of the right type; anything else is dropped. */
export function sanitizeSettings(value: unknown): Partial<AppSettings> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const out: Partial<AppSettings> = {};
  if (v.theme === 'light' || v.theme === 'dark') out.theme = v.theme;
  if (typeof v.showLogsOnStart === 'boolean') out.showLogsOnStart = v.showLogsOnStart;
  if (typeof v.showResultsOnFinish === 'boolean') out.showResultsOnFinish = v.showResultsOnFinish;
  // Empty means "follow the backend"; anything else must be a usable *_test PostgreSQL URL.
  if (typeof v.testDatabaseUrl === 'string') {
    const url = v.testDatabaseUrl.trim();
    if (url === '' || checkTestDatabaseUrl(url) === null) out.testDatabaseUrl = url;
  }
  if (typeof v.testinyProject === 'string') {
    const project = v.testinyProject.trim();
    // A key, id or name: one line, reasonable length.
    if (project.length <= 100 && !/[\u0000-\u001f]/.test(project)) out.testinyProject = project;
  }
  if (typeof v.testinyAutoUpload === 'boolean') out.testinyAutoUpload = v.testinyAutoUpload;
  return out;
}

/** The app's preferences in one JSON file next to the history. */
export class SettingsStore {
  constructor(private readonly file: string) {}

  get(): AppSettings {
    if (!existsSync(this.file)) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...sanitizeSettings(JSON.parse(readFileSync(this.file, 'utf8'))) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  /** Applies the valid part of `patch` and returns the full settings. */
  update(patch: unknown): AppSettings {
    const next = { ...this.get(), ...sanitizeSettings(patch) };
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, this.file);
    return next;
  }
}
