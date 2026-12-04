import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { checkTestDatabaseUrl, maskUrl } from '@shared/database';
import type { DatabaseInfo } from '@shared/types';

/**
 * The database the backend's e2e setup (backend/test/e2e-setup.ts) picks on its own: TEST_DATABASE_URL,
 * else `<name>_test` next to the development database from backend/.env (DATABASE_URL, or DB_HOST, DB_PORT,
 * DB_USER, DB_PASSWORD, DB_NAME as in src/config/configuration.ts), else a Testcontainers PostgreSQL.
 * Returns the full URL; callers mask it before it leaves the main process.
 */
export function detectTestDatabase(
  backendDir: string,
  env: NodeJS.ProcessEnv = process.env,
): { url: string | null; source: string; error?: string } {
  if (env.TEST_DATABASE_URL) return { url: env.TEST_DATABASE_URL, source: 'TEST_DATABASE_URL in the environment' };
  const envFile = join(backendDir, '.env');
  if (!existsSync(envFile)) return { url: null, source: 'Testcontainers (backend/.env is missing; needs Docker)' };
  try {
    const fileEnv = parseEnv(readFileSync(envFile, 'utf8'));
    const url = new URL(developmentUrl(fileEnv));
    url.pathname = `/${decodeURIComponent(url.pathname.slice(1))}_test`;
    return { url: url.toString(), source: 'backend/.env' };
  } catch (err) {
    return { url: null, source: 'backend/.env', error: `Could not read backend/.env: ${(err as Error).message}` };
  }
}

/** Same rule as the backend's configuration: DATABASE_URL wins, otherwise it's built from DB_*. */
function developmentUrl(env: Record<string, string | undefined>): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.DB_USER || env.DB_NAME) {
    if (!env.DB_USER || !env.DB_NAME) throw new Error('DB_USER and DB_NAME must both be set');
    const user = encodeURIComponent(env.DB_USER);
    const password = encodeURIComponent(env.DB_PASSWORD ?? '');
    return `postgres://${user}:${password}@${env.DB_HOST ?? 'localhost'}:${env.DB_PORT ?? '5432'}/${env.DB_NAME}`;
  }
  return 'postgres://postgres:postgres@localhost:5432/campussport';
}

/** What the window shows: the backend's choice (password hidden) and the one the next run will use. */
export function databaseInfo(backendDir: string, customUrl: string, env: NodeJS.ProcessEnv = process.env): DatabaseInfo {
  const detected = detectTestDatabase(backendDir, env);
  const backend = { url: detected.url ? maskUrl(detected.url) : null, source: detected.source, error: detected.error };
  const custom = customUrl.trim();
  if (custom) {
    const problem = checkTestDatabaseUrl(custom);
    return { backend, effective: maskUrl(custom), usingCustom: true, error: problem ?? undefined };
  }
  const problem = detected.url ? checkTestDatabaseUrl(detected.url) : null;
  return { backend, effective: backend.url, usingCustom: false, error: detected.error ?? problem ?? undefined };
}
