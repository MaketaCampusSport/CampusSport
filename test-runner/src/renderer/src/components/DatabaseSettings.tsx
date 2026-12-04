import { useEffect, useState } from 'react';
import { checkTestDatabaseUrl, describeDatabase } from '@shared/database';
import type { AppSettings, DatabaseInfo } from '@shared/types';
import { Switch } from './Switch';

interface Props {
  settings: AppSettings;
  info: DatabaseInfo | null;
  onChange(patch: Partial<AppSettings>): void;
}

/** The e2e/security database: the backend's own choice (backend/.env) or a URL entered here. */
export function DatabaseSettings({ settings, info, onChange }: Props) {
  const followBackend = settings.testDatabaseUrl === '';
  const [custom, setCustom] = useState(settings.testDatabaseUrl);
  const [editing, setEditing] = useState(false);
  const [touched, setTouched] = useState(false);
  useEffect(() => setCustom(settings.testDatabaseUrl), [settings.testDatabaseUrl]);

  const showField = editing || !followBackend;
  const problem = custom.trim() ? checkTestDatabaseUrl(custom) : 'Enter the database URL.';
  const dirty = custom.trim() !== settings.testDatabaseUrl;
  const backend = info?.backend;

  return (
    <div className="card">
      <div className="card__head">
        <h3>Test database</h3>
      </div>
      <p className="setting__intro">
        The backend e2e and security suites drop and recreate this database&apos;s schema, so its name must end in{' '}
        <code>_test</code>.
      </p>

      <div className="setting setting--static">
        <span className="setting__text">
          <span className="setting__label">From the backend</span>
          {backend?.url ? (
            <>
              <span className="setting__desc">
                {describeDatabase(backend.url)} · read from {backend.source}
              </span>
              <code className="db-url">{backend.url}</code>
            </>
          ) : (
            <span className="setting__desc">{backend ? backend.source : 'Reading backend/.env…'}</span>
          )}
          {backend?.error && <span className="field-error">{backend.error}</span>}
        </span>
      </div>

      <Switch
        label="Use the backend's database"
        description="On: the suites pick <DB_NAME>_test from backend/.env, as on the command line. Off: they use the URL below (TEST_DATABASE_URL)."
        checked={!showField}
        onChange={(on) => {
          if (on) {
            setEditing(false);
            setTouched(false);
            onChange({ testDatabaseUrl: '' });
          } else {
            setEditing(true);
            // Start from the backend's URL, so usually only the name or host needs changing.
            if (!custom.trim()) void window.testRunner.backendDatabaseUrl().then((url) => url && setCustom(url));
          }
        }}
      />

      {showField && (
        <form
          className="db-form"
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (!problem) onChange({ testDatabaseUrl: custom.trim() });
          }}
        >
          <label className="db-form__label" htmlFor="db-url">
            Database URL
          </label>
          <div className="db-form__row">
            <input
              id="db-url"
              className="db-form__input"
              type="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="postgres://postgres:password@localhost:5432/campussport_test"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!problem}
              aria-describedby="db-url-help"
            />
            <button className="button button--save" type="submit" disabled={!dirty}>
              Save
            </button>
          </div>
          <span id="db-url-help" className={touched && problem ? 'field-error' : 'setting__desc'}>
            {touched && problem
              ? problem
              : !dirty && settings.testDatabaseUrl
                ? `Saved: the next e2e run uses ${describeDatabase(settings.testDatabaseUrl)}.`
                : 'Saved in settings.json on this computer, password included.'}
          </span>
        </form>
      )}

      {info?.error && !showField && <p className="field-error setting__intro">{info.error}</p>}
    </div>
  );
}
