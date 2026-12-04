import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings, SettingsStore } from './settings';

describe('SettingsStore', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'settings-'));
    file = join(dir, 'nested', 'settings.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('starts in light mode with both tab switches on', () => {
    expect(new SettingsStore(file).get()).toEqual({
      theme: 'light',
      showLogsOnStart: true,
      showResultsOnFinish: true,
      testDatabaseUrl: '',
      testinyProject: '',
      testinyAutoUpload: false,
    });
  });

  it('saves a change and keeps the other settings', () => {
    const store = new SettingsStore(file);
    expect(store.update({ theme: 'dark' })).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
    store.update({ showLogsOnStart: false });
    expect(new SettingsStore(file).get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', showLogsOnStart: false });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ theme: 'dark' });
  });

  it('ignores unknown keys and wrong types from the window', () => {
    const store = new SettingsStore(file);
    expect(store.update({ theme: 'purple', showLogsOnStart: 'yes', extra: 1 })).toEqual(DEFAULT_SETTINGS);
    expect(JSON.parse(readFileSync(file, 'utf8'))).not.toHaveProperty('extra');
  });

  it('falls back to the defaults on a damaged file, and fills in missing keys', () => {
    writeFileSync(join(dir, 'bad.json'), '{ nope');
    expect(new SettingsStore(join(dir, 'bad.json')).get()).toEqual(DEFAULT_SETTINGS);
    writeFileSync(join(dir, 'old.json'), '{"theme":"dark"}');
    expect(new SettingsStore(join(dir, 'old.json')).get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });
});

describe('sanitizeSettings', () => {
  it('keeps a trimmed one-line Testiny project and a boolean auto-upload', () => {
    expect(sanitizeSettings({ testinyProject: ' CS ', testinyAutoUpload: true })).toEqual({ testinyProject: 'CS', testinyAutoUpload: true });
    expect(sanitizeSettings({ testinyProject: 'a\nb', testinyAutoUpload: 'yes' })).toEqual({});
    expect(sanitizeSettings({ testinyProject: 'x'.repeat(101) })).toEqual({});
    expect(sanitizeSettings({ testinyApiKey: 'secret' })).toEqual({});
  });

  it('keeps a valid *_test URL (trimmed) or an empty one, and drops anything else', () => {
    expect(sanitizeSettings({ testDatabaseUrl: ' postgres://u:p@h/cs_test ' })).toEqual({ testDatabaseUrl: 'postgres://u:p@h/cs_test' });
    expect(sanitizeSettings({ testDatabaseUrl: '' })).toEqual({ testDatabaseUrl: '' });
    expect(sanitizeSettings({ testDatabaseUrl: 'postgres://u:p@h/campussport' })).toEqual({});
    expect(sanitizeSettings({ testDatabaseUrl: 42 })).toEqual({});
  });

  it('accepts only objects', () => {
    for (const bad of [null, undefined, 'dark', 1, ['dark']]) expect(sanitizeSettings(bad)).toEqual({});
  });
});
