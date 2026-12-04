import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  DatabaseInfo,
  ProgressEvent,
  RunSummary,
  SuiteId,
  SuiteInfo,
  SuiteResult,
  SuiteStatus,
  TestinyInfo,
  TestinyStatus,
} from '@shared/types';
import { HistoryView } from './components/HistoryView';
import { LogsView } from './components/LogsView';
import { ResultsView } from './components/ResultsView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TestinyUpload } from './components/TestinyUpload';
import { LogStore } from './logStore';

type Tab = 'results' | 'logs' | 'history' | 'settings';

const DEFAULTS: AppSettings = {
  theme: 'light',
  showLogsOnStart: true,
  showResultsOnFinish: true,
  testDatabaseUrl: '',
  testinyProject: '',
  testinyAutoUpload: false,
};
const api = window.testRunner;

export function App() {
  const [suites, setSuites] = useState<SuiteInfo[]>([]);
  const [selected, setSelected] = useState<Set<SuiteId>>(new Set());
  const [statuses, setStatuses] = useState<Partial<Record<SuiteId, SuiteStatus>>>({});
  const [results, setResults] = useState<Partial<Record<SuiteId, SuiteResult>>>({});
  const [progress, setProgress] = useState<Partial<Record<SuiteId, ProgressEvent>>>({});
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('results');
  const [settings, setSettings] = useState<AppSettings>(DEFAULTS);
  const [database, setDatabase] = useState<DatabaseInfo | null>(null);
  const [testiny, setTestiny] = useState<TestinyInfo | null>(null);
  const [upload, setUpload] = useState<TestinyStatus | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // The run-finished listener is registered once; it reads the current settings through this ref.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const logs = useRef(new LogStore());
  const [logVersion, setLogVersion] = useState(0);

  useEffect(() => {
    void api.listSuites().then((list) => {
      setSuites(list);
      setSelected(new Set(list.filter((s) => s.defaultSelected).map((s) => s.id)));
    });
    void api.history().then(setHistory);
    void api.getSettings().then(setSettings);
    void api.databaseInfo().then(setDatabase);
    void api.testinyInfo().then(setTestiny);
    void api.testinyStatus().then(setUpload);
    const off = [
      api.onTestinyStatus((status) => {
        setUpload(status);
        if (status.state === 'uploading') setUploadError(null);
      }),
      api.onLog((lines) => {
        logs.current.append(lines);
        setLogVersion((v) => v + 1);
      }),
      api.onProgress((event) => setProgress((p) => ({ ...p, [event.suite]: event }))),
      api.onStatus(({ suite, status }) => setStatuses((s) => ({ ...s, [suite]: status }))),
      api.onSuiteResult((result) => setResults((r) => ({ ...r, [result.suite]: result }))),
      api.onRunFinished((summary) => {
        setRunning(false);
        setFinishedAt(Date.now());
        setHistory((h) => [...h, summary]);
        if (settingsRef.current.showResultsOnFinish) setTab((t) => (t === 'logs' ? 'results' : t));
      }),
    ];
    return () => off.forEach((fn) => fn());
  }, []);

  const start = useCallback(async () => {
    // backend/.env may have changed since the app opened.
    void api.databaseInfo().then(setDatabase);
    const ids = suites.filter((s) => selected.has(s.id)).map((s) => s.id);
    logs.current.clear();
    setLogVersion((v) => v + 1);
    setResults({});
    setStatuses({});
    setProgress({});
    setStartError(null);
    setUploadError(null);
    const res = await api.start(ids);
    if (!res.ok) {
      setStartError(res.error ?? 'The run could not start.');
      return;
    }
    setRunning(true);
    setStartedAt(Date.now());
    setFinishedAt(null);
    if (settings.showLogsOnStart) setTab('logs');
  }, [suites, selected, settings.showLogsOnStart]);

  const toggle = useCallback((id: SuiteId) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const changeSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setSettings(await api.setSettings(patch));
    if ('testDatabaseUrl' in patch) setDatabase(await api.databaseInfo());
    if ('testinyProject' in patch) setTestiny(await api.testinyInfo());
  }, []);

  const saveTestinyKey = useCallback(async (key: string) => {
    const res = await api.setTestinyKey(key);
    setTestiny(await api.testinyInfo());
    return res;
  }, []);

  const clearTestinyKey = useCallback(async () => {
    await api.clearTestinyKey();
    const info = await api.testinyInfo();
    setTestiny(info);
    // Without a key nothing can be uploaded automatically.
    if (!info.ready) setSettings(await api.setSettings({ testinyAutoUpload: false }));
  }, []);

  const uploadToTestiny = useCallback(async () => {
    setUploadError(null);
    const res = await api.uploadToTestiny();
    if (!res.ok) setUploadError(res.error ?? 'The upload could not start.');
  }, []);

  const clearHistory = useCallback(async () => {
    await api.clearHistory();
    setHistory([]);
  }, []);

  const failures = useMemo(() => Object.values(results).reduce((n, r) => n + (r?.counts.failed ?? 0), 0), [results]);

  return (
    <div className="app">
      <Sidebar
        suites={suites}
        selected={selected}
        statuses={statuses}
        results={results}
        progress={progress}
        running={running}
        startedAt={startedAt}
        finishedAt={finishedAt}
        error={startError}
        theme={settings.theme}
        database={database}
        onOpenSettings={() => setTab('settings')}
        onToggleTheme={() => void changeSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        onToggle={toggle}
        onStart={start}
        onCancel={() => void api.cancel()}
      />
      <main className="main">
        <nav className="tabs" role="tablist">
          <TabButton id="results" tab={tab} onSelect={setTab}>
            Results{failures > 0 && <span className="count count--failed">{failures}</span>}
          </TabButton>
          <TabButton id="logs" tab={tab} onSelect={setTab}>
            Logs<span className="count">{logs.current.lines.length.toLocaleString('en-US')}</span>
          </TabButton>
          <TabButton id="history" tab={tab} onSelect={setTab}>
            History<span className="count">{history.length}</span>
          </TabButton>
          <TabButton id="settings" tab={tab} onSelect={setTab}>
            Settings
          </TabButton>
        </nav>
        <section className="panel" role="tabpanel">
          {tab === 'results' && (
            <ResultsView
              suites={suites}
              results={results}
              running={running}
              statuses={statuses}
              progress={progress}
              testiny={
                <TestinyUpload
                  info={testiny}
                  status={upload}
                  running={running}
                  error={uploadError}
                  onUpload={() => void uploadToTestiny()}
                  onOpenSettings={() => setTab('settings')}
                />
              }
            />
          )}
          {tab === 'logs' && <LogsView store={logs.current} version={logVersion} suites={suites} running={running} />}
          {tab === 'history' && <HistoryView suites={suites} history={history} onClear={clearHistory} />}
          {tab === 'settings' && (
            <SettingsView
              settings={settings}
              database={database}
              testiny={testiny}
              onChange={(patch) => void changeSettings(patch)}
              onSaveTestinyKey={saveTestinyKey}
              onClearTestinyKey={() => void clearTestinyKey()}
            />
          )}
        </section>
      </main>
    </div>
  );
}

function TabButton(props: { id: Tab; tab: Tab; onSelect: (t: Tab) => void; children: React.ReactNode }) {
  const active = props.id === props.tab;
  return (
    <button role="tab" aria-selected={active} className={`tab${active ? ' tab--active' : ''}`} onClick={() => props.onSelect(props.id)}>
      {props.children}
    </button>
  );
}
