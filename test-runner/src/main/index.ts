import { join, resolve } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, shell } from 'electron';
import { maskUrl } from '@shared/database';
import type { AppSettings, RunSummary, SuiteId } from '@shared/types';
import { databaseInfo, detectTestDatabase } from './database';
import { HistoryStore } from './history';
import { findNode } from './node-path';
import { Runner } from './runner';
import { SettingsStore } from './settings';
import { isSuiteId, SUITES } from './suites';
import { findCli, TestinyUploader } from './testiny';
import { TestinyConfig } from './testiny-config';

// A separate data folder (history) for scripted checks of the app itself.
if (process.env.TEST_RUNNER_USER_DATA) app.setPath('userData', process.env.TEST_RUNNER_USER_DATA);

/** The repository root: test-runner/ sits next to backend/ and frontend/. */
const repoRoot = resolve(app.getAppPath(), '..');
const history = new HistoryStore(join(app.getPath('userData'), 'history.json'));
const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'));
const BACKGROUND = { light: '#f9f9f9', dark: '#0b0b0b' } as const;

/** The theme drives prefers-color-scheme in the window, so the CSS and charts follow it. */
function applyTheme(theme: AppSettings['theme']): void {
  nativeTheme.themeSource = theme;
  if (window && !window.isDestroyed()) window.setBackgroundColor(BACKGROUND[theme]);
}
let window: BrowserWindow | null = null;

const send = (channel: string, payload: unknown) => {
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
};

const backendDir = join(repoRoot, 'backend');
const DB_SUITES: readonly SuiteId[] = ['backend-e2e', 'backend-security'];

/** The e2e suites get the database from Settings; empty leaves the choice to the backend (backend/.env). */
function suiteEnv(id: SuiteId): { env: Record<string, string>; note?: string } {
  if (!DB_SUITES.includes(id)) return { env: {} };
  const custom = settings.get().testDatabaseUrl;
  if (custom) return { env: { TEST_DATABASE_URL: custom }, note: `Test database (from Settings): ${maskUrl(custom)}` };
  const info = databaseInfo(backendDir, '');
  return { env: {}, note: `Test database (${info.backend.source}): ${info.effective ?? 'Testcontainers'}` };
}

const nodePath = findNode();
const testiny = new TestinyConfig(
  join(app.getPath('userData'), 'testiny-key.bin'),
  safeStorage,
  () => settings.get().testinyProject,
);
const uploader = new TestinyUploader({
  repoRoot,
  cli: findCli(nodePath),
  credentials: () => testiny.credentials(),
  log: (lines) => send('run:log', lines),
  status: (status) => send('testiny:status', status),
});

const runner = new Runner({
  repoRoot,
  suiteEnv,
  expectedFiles: (id) => {
    const runs = history.list();
    for (let i = runs.length - 1; i >= 0; i--) {
      const files = runs[i]!.suites.find((s) => s.suite === id)?.files;
      if (files !== undefined) return files;
    }
    return null;
  },
  tmpDir: join(app.getPath('temp'), 'campussport-test-runner'),
  nodePath,
  events: {
    log: (lines) => send('run:log', lines),
    status: (event) => send('run:status', event),
    suiteResult: (result) => send('run:suite-result', result),
    progress: (event) => send('run:progress', event),
    runFinished: (summary: RunSummary) => {
      history.add(summary);
      send('run:finished', summary);
      if (settings.get().testinyAutoUpload && testiny.info().ready) {
        const res = uploader.upload(runner.lastResults);
        if (!res.ok) send('run:log', [{ suite: summary.suites[0]?.suite ?? 'backend-unit', stream: 'system', text: `Testiny: ${res.error}` }]);
      }
    },
  },
});

function createWindow(): void {
  const { theme } = settings.get();
  applyTheme(theme);
  window = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 620,
    title: 'CampusSport – Tests',
    backgroundColor: BACKGROUND[theme],
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.once('ready-to-show', () => window?.show());
  // Links never open inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void window.loadFile(join(__dirname, '../renderer/index.html'));
}

ipcMain.handle('suites:list', () => SUITES);
ipcMain.handle('run:start', (_event, ids: unknown) => {
  if (!Array.isArray(ids) || !ids.every(isSuiteId)) return { ok: false, error: 'Unknown suite.' };
  if (uploader.isUploading) return { ok: false, error: 'Wait for the Testiny upload to finish.' };
  return runner.start(ids);
});
ipcMain.handle('run:cancel', () => runner.cancel());
ipcMain.handle('history:list', () => history.list());
ipcMain.handle('history:clear', () => history.clear());
ipcMain.handle('settings:get', () => settings.get());
ipcMain.handle('database:info', () => databaseInfo(backendDir, settings.get().testDatabaseUrl));
ipcMain.handle('database:backend-url', () => detectTestDatabase(backendDir).url);
ipcMain.handle('testiny:info', () => testiny.info());
ipcMain.handle('testiny:set-key', (_event, key: unknown) => testiny.setKey(key));
ipcMain.handle('testiny:clear-key', () => testiny.clearKey());
ipcMain.handle('testiny:status', () => uploader.status);
ipcMain.handle('testiny:upload', () => {
  if (runner.isRunning) return { ok: false, error: 'Wait for the run to finish.' };
  return uploader.upload(runner.lastResults);
});
ipcMain.handle('settings:set', (_event, patch: unknown) => {
  const next = settings.update(patch);
  applyTheme(next.theme);
  return next;
});

void app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => runner.cancel());
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
