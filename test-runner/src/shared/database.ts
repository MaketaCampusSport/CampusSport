/** Helpers for the e2e test database URL, shared by the main process and the window. */

/** Why `value` can't be the e2e database, or null when it can. The e2e setup resets the schema, so only *_test. */
export function checkTestDatabaseUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return 'Enter a full URL, like postgres://user:password@localhost:5432/campussport_test.';
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return 'The URL must start with postgres:// or postgresql://.';
  const name = databaseName(url);
  if (!name) return 'The URL must name a database.';
  if (!name.endsWith('_test')) return `"${name}" doesn't end in _test. The e2e setup refuses other databases, because it resets them.`;
  return null;
}

export function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.slice(1));
}

/** The URL with its password hidden, for display and logs. */
export function maskUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!url.password) return url.toString();
    // Set a plain marker and swap it after: assigning '•••' directly would percent-encode it.
    url.password = 'PASSWORD_HIDDEN';
    return url.toString().replace('PASSWORD_HIDDEN', '•••');
  } catch {
    return value;
  }
}

/** "campussport_test on localhost:5432" */
export function describeDatabase(value: string): string {
  try {
    const url = new URL(value);
    return `${databaseName(url)} on ${url.hostname}:${url.port || '5432'}`;
  } catch {
    return value;
  }
}
