import type { AppSettings } from '@shared/types';
import { Switch } from './Switch';

interface Props {
  settings: AppSettings;
  onChange(patch: Partial<AppSettings>): void;
}

export function SettingsView({ settings, onChange }: Props) {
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

      <p className="muted">Settings are saved on this computer, next to the run history.</p>
    </div>
  );
}
