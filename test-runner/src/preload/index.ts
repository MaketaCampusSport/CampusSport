import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { TestRunnerApi } from '@shared/types';

function subscribe<T>(channel: string, fn: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: TestRunnerApi = {
  listSuites: () => ipcRenderer.invoke('suites:list'),
  start: (ids) => ipcRenderer.invoke('run:start', ids),
  cancel: () => ipcRenderer.invoke('run:cancel'),
  history: () => ipcRenderer.invoke('history:list'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  databaseInfo: () => ipcRenderer.invoke('database:info'),
  backendDatabaseUrl: () => ipcRenderer.invoke('database:backend-url'),
  testinyInfo: () => ipcRenderer.invoke('testiny:info'),
  setTestinyKey: (key) => ipcRenderer.invoke('testiny:set-key', key),
  clearTestinyKey: () => ipcRenderer.invoke('testiny:clear-key'),
  testinyStatus: () => ipcRenderer.invoke('testiny:status'),
  uploadToTestiny: () => ipcRenderer.invoke('testiny:upload'),
  onTestinyStatus: (fn) => subscribe('testiny:status', fn),
  onLog: (fn) => subscribe('run:log', fn),
  onStatus: (fn) => subscribe('run:status', fn),
  onSuiteResult: (fn) => subscribe('run:suite-result', fn),
  onRunFinished: (fn) => subscribe('run:finished', fn),
  onProgress: (fn) => subscribe('run:progress', fn),
};

contextBridge.exposeInMainWorld('testRunner', api);
