import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkTestDatabaseUrl, describeDatabase, maskUrl } from '@shared/database';
import { databaseInfo, detectTestDatabase } from './database';

describe('detectTestDatabase (same rules as backend/test/e2e-setup.ts)', () => {
  let backend: string;
  const env = (body: string) => writeFileSync(join(backend, '.env'), body);
  beforeEach(() => (backend = mkdtempSync(join(tmpdir(), 'backend-'))));
  afterEach(() => rmSync(backend, { recursive: true, force: true }));

  it('builds <DB_NAME>_test from the DB_* variables, encoding the password', () => {
    env('NODE_ENV=development\nDB_HOST=db.local\nDB_PORT=5433\nDB_USER=postgres\nDB_PASSWORD=p@ss:w/rd\nDB_NAME=campussport\n');
    expect(detectTestDatabase(backend, {})).toEqual({
      url: 'postgres://postgres:p%40ss%3Aw%2Frd@db.local:5433/campussport_test',
      source: 'backend/.env',
    });
  });

  it('defaults the host and port like the backend config', () => {
    env('DB_USER=me\nDB_NAME=cs\n');
    expect(detectTestDatabase(backend, {}).url).toBe('postgres://me:@localhost:5432/cs_test');
  });

  it('DATABASE_URL wins over DB_*', () => {
    env('DATABASE_URL=postgresql://u:p@h:6000/app\nDB_USER=x\nDB_NAME=y\n');
    expect(detectTestDatabase(backend, {}).url).toBe('postgresql://u:p@h:6000/app_test');
  });

  it('TEST_DATABASE_URL in the environment wins over backend/.env', () => {
    env('DB_USER=x\nDB_NAME=y\n');
    expect(detectTestDatabase(backend, { TEST_DATABASE_URL: 'postgres://a:b@c/d_test' })).toEqual({
      url: 'postgres://a:b@c/d_test',
      source: 'TEST_DATABASE_URL in the environment',
    });
  });

  it('without backend/.env the backend falls back to Testcontainers', () => {
    expect(detectTestDatabase(backend, {})).toMatchObject({ url: null, source: expect.stringMatching(/Testcontainers/) });
  });

  it('reports a half-filled .env', () => {
    env('DB_USER=me\n');
    expect(detectTestDatabase(backend, {})).toMatchObject({ url: null, error: expect.stringMatching(/DB_NAME/) });
  });

  it('databaseInfo hides passwords and says what the next run uses', () => {
    env('DB_USER=postgres\nDB_PASSWORD=secret\nDB_NAME=campussport\n');
    const backendChoice = databaseInfo(backend, '', {});
    expect(backendChoice).toEqual({
      backend: { url: 'postgres://postgres:•••@localhost:5432/campussport_test', source: 'backend/.env', error: undefined },
      effective: 'postgres://postgres:•••@localhost:5432/campussport_test',
      usingCustom: false,
      error: undefined,
    });
    expect(JSON.stringify(backendChoice)).not.toContain('secret');

    const custom = databaseInfo(backend, 'postgres://ci:hidden@other:5432/ci_test', {});
    expect(custom).toMatchObject({ effective: 'postgres://ci:•••@other:5432/ci_test', usingCustom: true, error: undefined });
    expect(JSON.stringify(custom)).not.toContain('hidden');
  });

  it('databaseInfo flags a database the e2e setup would refuse', () => {
    env('DATABASE_URL=postgres://u:p@h/app\n');
    expect(databaseInfo(backend, 'postgres://u:p@h/app', {}).error).toMatch(/_test/);
  });
});

describe('shared database helpers', () => {
  it('checkTestDatabaseUrl accepts only PostgreSQL URLs naming a *_test database', () => {
    expect(checkTestDatabaseUrl('postgres://u:p@localhost:5432/campussport_test')).toBeNull();
    expect(checkTestDatabaseUrl(' postgresql://localhost/x_test ')).toBeNull();
    expect(checkTestDatabaseUrl('localhost/x_test')).toMatch(/full URL/);
    expect(checkTestDatabaseUrl('mysql://localhost/x_test')).toMatch(/postgres/);
    expect(checkTestDatabaseUrl('postgres://localhost/')).toMatch(/name a database/);
    expect(checkTestDatabaseUrl('postgres://localhost/campussport')).toMatch(/doesn't end in _test/);
  });

  it('maskUrl hides only the password', () => {
    expect(maskUrl('postgres://u:pw@h:1/db_test')).toBe('postgres://u:•••@h:1/db_test');
    expect(maskUrl('postgres://u@h/db_test')).toBe('postgres://u@h/db_test');
    expect(maskUrl('not a url')).toBe('not a url');
  });

  it('describeDatabase names the database and server', () => {
    expect(describeDatabase('postgres://u:p@localhost/campussport_test')).toBe('campussport_test on localhost:5432');
    expect(describeDatabase('postgres://u:p@db:6000/x_test')).toBe('x_test on db:6000');
  });
});
