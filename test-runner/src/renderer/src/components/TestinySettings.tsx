import { useEffect, useState } from 'react';
import type { AppSettings, TestinyInfo } from '@shared/types';
import { Switch } from './Switch';

interface Props {
  settings: AppSettings;
  info: TestinyInfo | null;
  onChange(patch: Partial<AppSettings>): void;
  onSaveKey(key: string): Promise<{ ok: boolean; error?: string }>;
  onClearKey(): void;
}

/** Testiny project, API key (kept encrypted in the main process) and auto-upload. */
export function TestinySettings({ settings, info, onChange, onSaveKey, onClearKey }: Props) {
  const [project, setProject] = useState(settings.testinyProject);
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState(false);
  useEffect(() => setProject(settings.testinyProject), [settings.testinyProject]);

  const projectDirty = project.trim() !== settings.testinyProject;
  const envProject = info?.projectSource === 'environment' ? info.project : null;

  const saveKey = async () => {
    setSavingKey(true);
    const res = await onSaveKey(key);
    setSavingKey(false);
    if (res.ok) {
      setKey('');
      setKeyError(null);
    } else setKeyError(res.error ?? 'The key was not saved.');
  };

  return (
    <div className="card">
      <div className="card__head">
        <h3>Testiny</h3>
        {info && (
          <span className={`badge ${info.ready ? 'badge--passed' : ''}`}>
            <span aria-hidden>{info.ready ? '✓' : '○'}</span>
            {info.ready ? 'Ready to upload' : 'Not set up'}
          </span>
        )}
      </div>
      <p className="setting__intro">
        Uploads each suite&apos;s JUnit file (<code>reports/junit/&lt;suite&gt;.xml</code>) as an automation run, one source per
        suite, like <code>npm run test:testiny</code>. Create an API key in Testiny under your profile menu → API keys, with
        write access to the project. The guide is <code>testing/testiny/README.md</code>.
      </p>

      <form
        className="db-form"
        onSubmit={(e) => {
          e.preventDefault();
          onChange({ testinyProject: project.trim() });
        }}
      >
        <label className="db-form__label" htmlFor="testiny-project">
          Project
        </label>
        <div className="db-form__row">
          <input
            id="testiny-project"
            className="db-form__input"
            type="text"
            spellCheck={false}
            autoComplete="off"
            maxLength={100}
            placeholder={envProject ?? 'CS'}
            value={project}
            onChange={(e) => setProject(e.target.value)}
          />
          <button className="button button--save" type="submit" disabled={!projectDirty}>
            Save
          </button>
        </div>
        <span className="setting__desc">
          {settings.testinyProject
            ? `Uploads go to project ${settings.testinyProject}.`
            : envProject
              ? `Using TESTINY_PROJECT from the environment: ${envProject}.`
              : 'The project key, id or name, for example CS.'}
        </span>
      </form>

      <form
        className="db-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveKey();
        }}
      >
        <label className="db-form__label" htmlFor="testiny-key">
          API key
        </label>
        {info?.keySource === 'app' ? (
          <div className="db-form__row db-form__row--saved">
            <span className="setting__desc">✓ A key is saved, encrypted on this computer.</span>
            <button className="button" type="button" onClick={onClearKey}>
              Remove
            </button>
          </div>
        ) : (
          <>
            <div className="db-form__row">
              <input
                id="testiny-key"
                className="db-form__input"
                type="password"
                spellCheck={false}
                autoComplete="off"
                placeholder={info?.keySource === 'environment' ? 'Using TESTINY_API_KEY from the environment' : 'Paste the key'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={info?.encryptionAvailable === false}
                aria-invalid={!!keyError}
                aria-describedby="testiny-key-help"
              />
              <button className="button button--save" type="submit" disabled={!key.trim() || savingKey}>
                Save
              </button>
            </div>
            <span id="testiny-key-help" className={keyError ? 'field-error' : 'setting__desc'}>
              {keyError ??
                (info?.encryptionAvailable === false
                  ? 'This computer has no keychain to encrypt the key. Set TESTINY_API_KEY in your shell instead.'
                  : 'Stored encrypted with the system keychain, never in settings.json, and never shown again.')}
            </span>
          </>
        )}
      </form>

      <Switch
        label="Upload results after every run"
        description={
          info?.ready
            ? 'Finished suites (passed or failed) are uploaded as soon as the run ends.'
            : 'Set the project and API key first.'
        }
        checked={settings.testinyAutoUpload}
        disabled={!info?.ready}
        onChange={(on) => onChange({ testinyAutoUpload: on })}
      />
    </div>
  );
}
