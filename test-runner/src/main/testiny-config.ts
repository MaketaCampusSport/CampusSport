import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { TestinyInfo } from '@shared/types';

/** The part of Electron's safeStorage we use (injected, so tests can fake it). */
export interface SecretBox {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export interface TestinyCredentials {
  project: string | null;
  key: string | null;
}

/**
 * Testiny project and API key. The project is a normal setting; the key is kept encrypted with the OS
 * keychain (safeStorage) in its own file and never leaves the main process. When the app has no value,
 * TESTINY_PROJECT / TESTINY_API_KEY from the environment are used, as in scripts/testiny.mjs.
 */
export class TestinyConfig {
  constructor(
    private readonly keyFile: string,
    private readonly box: SecretBox,
    private readonly appProject: () => string,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  credentials(): TestinyCredentials {
    return {
      project: this.appProject().trim() || this.env.TESTINY_PROJECT?.trim() || null,
      key: this.savedKey() ?? (this.env.TESTINY_API_KEY?.trim() || null),
    };
  }

  info(): TestinyInfo {
    const appProject = this.appProject().trim();
    const saved = this.savedKey() !== null;
    const { project, key } = this.credentials();
    return {
      project,
      projectSource: appProject ? 'app' : project ? 'environment' : null,
      hasKey: key !== null,
      keySource: saved ? 'app' : key ? 'environment' : null,
      encryptionAvailable: this.box.isEncryptionAvailable(),
      ready: project !== null && key !== null,
    };
  }

  setKey(value: unknown): { ok: boolean; error?: string } {
    const key = typeof value === 'string' ? value.trim() : '';
    if (!key || key.length > 1000 || /\s/.test(key)) return { ok: false, error: 'Paste the API key exactly as Testiny shows it.' };
    if (!this.box.isEncryptionAvailable()) {
      return {
        ok: false,
        error: 'This computer offers no keychain to encrypt the key. Set TESTINY_API_KEY in your shell instead.',
      };
    }
    mkdirSync(dirname(this.keyFile), { recursive: true });
    writeFileSync(this.keyFile, this.box.encryptString(key), { mode: 0o600 });
    return { ok: true };
  }

  clearKey(): void {
    rmSync(this.keyFile, { force: true });
  }

  private savedKey(): string | null {
    if (!existsSync(this.keyFile) || !this.box.isEncryptionAvailable()) return null;
    try {
      return this.box.decryptString(readFileSync(this.keyFile)) || null;
    } catch {
      // Encrypted on another computer or user account: treat as not saved.
      return null;
    }
  }
}
