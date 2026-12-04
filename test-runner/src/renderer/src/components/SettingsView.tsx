import type { AppSettings, DatabaseInfo, TestinyInfo } from '@shared/types';
import { DatabaseSettings } from './DatabaseSettings';
import { Switch } from './Switch';
import { TestinySettings } from './TestinySettings';

interface Props {
  settings: AppSettings;
  database: DatabaseInfo | null;
  testiny: TestinyInfo | null;
  onChange(patch: Partial<AppSettings>): void;
  onSaveTestinyKey(key: string): Promise<{ ok: boolean; error?: string }>;
  onClearTestinyKey(): void;
}

export function SettingsView({ settings, database, testiny, onChange, onSaveTestinyKey, onClearTestinyKey }: Props) {
  return (
    <div className="settings">
      <div className="card">
        <div className="card__head">
          <h3>Appearance</h3>
        </div>
        <Switch
          label="Dark mode"
          description="Light is the default. Charts, logs and the window switch together."
          checked={settings.theme === 'dark'}
          onChange={(on) => onChange({ theme: on ? 'dark' : 'light' })}
        />
      </div>

      <div className="card">
        <div className="card__head">
          <h3>During a run</h3>
        </div>
        <Switch
          label="Show the logs when a run starts"
          description="Opens the Logs tab as soon as you press Run."
          checked={settings.showLogsOnStart}
          onChange={(on) => onChange({ showLogsOnStart: on })}
        />
        <Switch
          label="Show the results when a run finishes"
          description="Goes back to the Results tab if the Logs tab is open."
          checked={settings.showResultsOnFinish}
          onChange={(on) => onChange({ showResultsOnFinish: on })}
        />
      </div>

      <DatabaseSettings settings={settings} info={database} onChange={onChange} />

      <TestinySettings
        settings={settings}
        info={testiny}
        onChange={onChange}
        onSaveKey={onSaveTestinyKey}
        onClearKey={onClearTestinyKey}
      />

      <p className="muted">Settings are saved on this computer, next to the run history.</p>
    </div>
  );
}
