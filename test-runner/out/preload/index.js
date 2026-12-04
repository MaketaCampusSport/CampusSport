let electron = require("electron");
// src/preload/index.ts
function subscribe(channel, fn) {
	const listener = (_event, payload) => fn(payload);
	electron.ipcRenderer.on(channel, listener);
	return () => electron.ipcRenderer.removeListener(channel, listener);
}
electron.contextBridge.exposeInMainWorld("testRunner", {
	listSuites: () => electron.ipcRenderer.invoke("suites:list"),
	start: (ids) => electron.ipcRenderer.invoke("run:start", ids),
	cancel: () => electron.ipcRenderer.invoke("run:cancel"),
	history: () => electron.ipcRenderer.invoke("history:list"),
	clearHistory: () => electron.ipcRenderer.invoke("history:clear"),
	getSettings: () => electron.ipcRenderer.invoke("settings:get"),
	setSettings: (patch) => electron.ipcRenderer.invoke("settings:set", patch),
	databaseInfo: () => electron.ipcRenderer.invoke("database:info"),
	backendDatabaseUrl: () => electron.ipcRenderer.invoke("database:backend-url"),
	testinyInfo: () => electron.ipcRenderer.invoke("testiny:info"),
	setTestinyKey: (key) => electron.ipcRenderer.invoke("testiny:set-key", key),
	clearTestinyKey: () => electron.ipcRenderer.invoke("testiny:clear-key"),
	testinyStatus: () => electron.ipcRenderer.invoke("testiny:status"),
	uploadToTestiny: () => electron.ipcRenderer.invoke("testiny:upload"),
	onTestinyStatus: (fn) => subscribe("testiny:status", fn),
	onLog: (fn) => subscribe("run:log", fn),
	onStatus: (fn) => subscribe("run:status", fn),
	onSuiteResult: (fn) => subscribe("run:suite-result", fn),
	onRunFinished: (fn) => subscribe("run:finished", fn),
	onProgress: (fn) => subscribe("run:progress", fn)
});
