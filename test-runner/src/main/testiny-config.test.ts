import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestinyConfig, type SecretBox } from './testiny-config';

/** A stand-in for Electron's safeStorage: reversible, but not plain text. */
const box = (available = true): SecretBox => ({
  isEncryptionAvailable: () => available,
  encryptString: (text) => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
  decryptString: (data) => {
    const s = data.toString();
    if (!s.startsWith('enc:')) throw new Error('not ours');
    return Buffer.from(s.slice(4), 'base64').toString();
  },
});

describe('TestinyConfig', () => {
  let dir: string;
  let file: string;
  let project: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'testiny-'));
    file = join(dir, 'nested', 'testiny-key.bin');
    project = '';
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const config = (env: NodeJS.ProcessEnv = {}, b = box()) => new TestinyConfig(file, b, () => project, env);

  it('is not ready with nothing set', () => {
    expect(config().info()).toEqual({
      project: null,
      projectSource: null,
      hasKey: false,
      keySource: null,
      encryptionAvailable: true,
      ready: false,
    });
  });

  it('stores the key encrypted, owner-only, and never reports it', () => {
    project = 'CS';
    const c = config();
    expect(c.setKey('  tk_live_123  ')).toEqual({ ok: true });
    expect(readFileSync(file, 'utf8')).not.toContain('tk_live_123');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(c.credentials()).toEqual({ project: 'CS', key: 'tk_live_123' });
    const info = c.info();
    expect(info).toMatchObject({ project: 'CS', projectSource: 'app', hasKey: true, keySource: 'app', ready: true });
    expect(JSON.stringify(info)).not.toContain('tk_live_123');
    c.clearKey();
    expect(c.info()).toMatchObject({ hasKey: false, ready: false });
  });

  it('falls back to TESTINY_PROJECT and TESTINY_API_KEY, and app values win', () => {
    const env = { TESTINY_PROJECT: 'ENV', TESTINY_API_KEY: 'env-key' };
    expect(config(env).credentials()).toEqual({ project: 'ENV', key: 'env-key' });
    expect(config(env).info()).toMatchObject({ projectSource: 'environment', keySource: 'environment', ready: true });
    project = 'CS';
    config().setKey('app-key');
    expect(config(env).credentials()).toEqual({ project: 'CS', key: 'app-key' });
  });

  it('rejects an empty or malformed key', () => {
    for (const bad of ['', '   ', 'two words', 42, null]) expect(config().setKey(bad).ok).toBe(false);
  });

  it('refuses to save without OS encryption, and says what to do instead', () => {
    const res = config({}, box(false)).setKey('k');
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/TESTINY_API_KEY/) });
    expect(config({}, box(false)).info().encryptionAvailable).toBe(false);
  });

  it('ignores a key file it cannot decrypt (another computer or account)', () => {
    config().setKey('k');
    writeFileSync(file, 'garbage');
    expect(config().credentials().key).toBeNull();
  });
});
