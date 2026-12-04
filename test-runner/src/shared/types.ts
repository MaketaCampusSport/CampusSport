/** Identifiers of the suites the app can run; the main process maps each one to a fixed command. */
export type SuiteId = 'backend-unit' | 'frontend-unit' | 'backend-e2e' | 'backend-security';

export interface SuiteInfo {
  id: SuiteId;
  label: string;
  /** Package folder the command runs in. */
  cwd: 'backend' | 'frontend';
  /** What must be running or installed first; shown next to the checkbox. */
  needs?: string;
  /** Checked when the app opens. */
  defaultSelected: boolean;
}

export type SuiteStatus = 'idle' | 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'cancelled';

export interface LogLine {
  suite: SuiteId;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface FileResult {
  /** Relative to the package folder. */
  path: string;
  status: 'passed' | 'failed';
  durationMs: number;
  tests: number;
  failed: number;
}

export interface FailedTest {
  file: string;
  /** describe() blocks, outermost first. */
  ancestors: string[];
  title: string;
  messages: string[];
}

export interface Counts {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface SuiteResult {
  suite: SuiteId;
  status: Exclude<SuiteStatus, 'idle' | 'queued' | 'running'>;
  counts: Counts;
  durationMs: number;
  files: FileResult[];
  failures: FailedTest[];
  exitCode: number | null;
  /** Why there are no results (crash, missing report, cancelled). */
  error?: string;
}

export interface RunSummary {
  id: string;
  startedAt: string;
  finishedAt: string;
  branch: string | null;
  commit: string | null;
  suites: Pick<SuiteResult, 'suite' | 'status' | 'counts' | 'durationMs'>[];
}

export interface StatusEvent {
  suite: SuiteId;
  status: SuiteStatus;
}

export interface StartResult {
  ok: boolean;
  error?: string;
}

export interface AppSettings {
  /** Light by default; the window, native controls and charts follow it. */
  theme: 'light' | 'dark';
  /** Open the Logs tab when a run starts. */
  showLogsOnStart: boolean;
  /** Go back to the Results tab when a run finishes (if Logs is open). */
  showResultsOnFinish: boolean;
}

/** The API the preload script exposes as `window.testRunner`. */
export interface TestRunnerApi {
  listSuites(): Promise<SuiteInfo[]>;
  start(ids: SuiteId[]): Promise<StartResult>;
  cancel(): Promise<void>;
  history(): Promise<RunSummary[]>;
  clearHistory(): Promise<void>;
  getSettings(): Promise<AppSettings>;
  /** Saves the valid part of `patch`; returns the full settings. */
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  onLog(fn: (lines: LogLine[]) => void): () => void;
  onStatus(fn: (event: StatusEvent) => void): () => void;
  onSuiteResult(fn: (result: SuiteResult) => void): () => void;
  onRunFinished(fn: (summary: RunSummary) => void): () => void;
}
