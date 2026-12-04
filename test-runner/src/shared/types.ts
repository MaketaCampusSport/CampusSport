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
  /** The JUnit file (reports/junit/<suite>.xml) when the run wrote one; what Testiny uploads. */
  junit: string | null;
  /** Why there are no results (crash, missing report, cancelled). */
  error?: string;
}

export interface RunSummary {
  id: string;
  startedAt: string;
  finishedAt: string;
  branch: string | null;
  commit: string | null;
  suites: RunSuiteSummary[];
}

export type RunSuiteSummary = Pick<SuiteResult, 'suite' | 'status' | 'counts' | 'durationMs'> & {
  /** Test files in the run; the expected total for the next run's progress. Missing in older entries. */
  files?: number;
  /** Failing tests as "file › describe › title" (at most 200), for flaky-test detection. Missing in older entries. */
  failedTests?: string[];
};

/** Live progress of a running suite, counted from the finished-file lines of its output. */
export interface ProgressEvent {
  suite: SuiteId;
  done: number;
  failed: number;
  /** Files in the suite's last recorded run, or null when unknown. */
  expected: number | null;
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
  /**
   * The database for the e2e and security suites, passed as TEST_DATABASE_URL. Empty: let the backend pick
   * it from backend/.env (`<DB_NAME>_test`).
   */
  testDatabaseUrl: string;
  /** Testiny project (key, id or name, e.g. CS). Empty: TESTINY_PROJECT from the environment. */
  testinyProject: string;
  /** Upload every finished run to Testiny. */
  testinyAutoUpload: boolean;
}

/** Where the Testiny settings come from. The API key itself never reaches the window. */
export interface TestinyInfo {
  project: string | null;
  projectSource: 'app' | 'environment' | null;
  hasKey: boolean;
  keySource: 'app' | 'environment' | null;
  /** False where the OS offers no keychain: the key can't be saved in the app then. */
  encryptionAvailable: boolean;
  /** Both a project and a key are set. */
  ready: boolean;
}

export interface TestinySuiteUpload {
  suite: SuiteId;
  ok: boolean;
  message: string;
}

export interface TestinyStatus {
  state: 'idle' | 'uploading' | 'done' | 'failed';
  project: string | null;
  /** The suite being uploaded. */
  current: SuiteId | null;
  suites: TestinySuiteUpload[];
  finishedAt: string | null;
  /** Why nothing was uploaded. */
  error?: string;
}

export interface DatabaseInfo {
  /** What the backend picks on its own; the password is hidden. */
  backend: { url: string | null; source: string; error?: string };
  /** The URL the next e2e run uses (password hidden); null means Testcontainers. */
  effective: string | null;
  usingCustom: boolean;
  /** Why the e2e suites would refuse or fail to use it. */
  error?: string;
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
  databaseInfo(): Promise<DatabaseInfo>;
  /** The backend's test database URL with its password, to start editing from; null with Testcontainers. */
  backendDatabaseUrl(): Promise<string | null>;
  testinyInfo(): Promise<TestinyInfo>;
  /** Saves the API key encrypted on this computer. */
  setTestinyKey(key: string): Promise<{ ok: boolean; error?: string }>;
  clearTestinyKey(): Promise<void>;
  testinyStatus(): Promise<TestinyStatus>;
  /** Uploads the last run's JUnit files. */
  uploadToTestiny(): Promise<StartResult>;
  onTestinyStatus(fn: (status: TestinyStatus) => void): () => void;
  onLog(fn: (lines: LogLine[]) => void): () => void;
  onStatus(fn: (event: StatusEvent) => void): () => void;
  onSuiteResult(fn: (result: SuiteResult) => void): () => void;
  onRunFinished(fn: (summary: RunSummary) => void): () => void;
  onProgress(fn: (event: ProgressEvent) => void): () => void;
}
