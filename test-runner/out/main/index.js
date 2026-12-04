let node_path = require("node:path");
let electron = require("electron");
let node_fs = require("node:fs");
let node_util = require("node:util");
let node_child_process = require("node:child_process");
let node_crypto = require("node:crypto");
// src/shared/database.ts
/** Helpers for the e2e test database URL, shared by the main process and the window. */
/** Why `value` can't be the e2e database, or null when it can. The e2e setup resets the schema, so only *_test. */
function checkTestDatabaseUrl(value) {
	let url;
	try {
		url = new URL(value.trim());
	} catch {
		return "Enter a full URL, like postgres://user:password@localhost:5432/campussport_test.";
	}
	if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return "The URL must start with postgres:// or postgresql://.";
	const name = databaseName(url);
	if (!name) return "The URL must name a database.";
	if (!name.endsWith("_test")) return `"${name}" doesn't end in _test. The e2e setup refuses other databases, because it resets them.`;
	return null;
}
function databaseName(url) {
	return decodeURIComponent(url.pathname.slice(1));
}
/** The URL with its password hidden, for display and logs. */
function maskUrl(value) {
	try {
		const url = new URL(value);
		if (!url.password) return url.toString();
		url.password = "PASSWORD_HIDDEN";
		return url.toString().replace("PASSWORD_HIDDEN", "•••");
	} catch {
		return value;
	}
}
// src/main/database.ts
/**
* The database the backend's e2e setup (backend/test/e2e-setup.ts) picks on its own: TEST_DATABASE_URL,
* else `<name>_test` next to the development database from backend/.env (DATABASE_URL, or DB_HOST, DB_PORT,
* DB_USER, DB_PASSWORD, DB_NAME as in src/config/configuration.ts), else a Testcontainers PostgreSQL.
* Returns the full URL; callers mask it before it leaves the main process.
*/
function detectTestDatabase(backendDir, env = process.env) {
	if (env.TEST_DATABASE_URL) return {
		url: env.TEST_DATABASE_URL,
		source: "TEST_DATABASE_URL in the environment"
	};
	const envFile = (0, node_path.join)(backendDir, ".env");
	if (!(0, node_fs.existsSync)(envFile)) return {
		url: null,
		source: "Testcontainers (backend/.env is missing; needs Docker)"
	};
	try {
		const fileEnv = (0, node_util.parseEnv)((0, node_fs.readFileSync)(envFile, "utf8"));
		const url = new URL(developmentUrl(fileEnv));
		url.pathname = `/${decodeURIComponent(url.pathname.slice(1))}_test`;
		return {
			url: url.toString(),
			source: "backend/.env"
		};
	} catch (err) {
		return {
			url: null,
			source: "backend/.env",
			error: `Could not read backend/.env: ${err.message}`
		};
	}
}
/** Same rule as the backend's configuration: DATABASE_URL wins, otherwise it's built from DB_*. */
function developmentUrl(env) {
	if (env.DATABASE_URL) return env.DATABASE_URL;
	if (env.DB_USER || env.DB_NAME) {
		if (!env.DB_USER || !env.DB_NAME) throw new Error("DB_USER and DB_NAME must both be set");
		return `postgres://${encodeURIComponent(env.DB_USER)}:${encodeURIComponent(env.DB_PASSWORD ?? "")}@${env.DB_HOST ?? "localhost"}:${env.DB_PORT ?? "5432"}/${env.DB_NAME}`;
	}
	return "postgres://postgres:postgres@localhost:5432/campussport";
}
/** What the window shows: the backend's choice (password hidden) and the one the next run will use. */
function databaseInfo(backendDir, customUrl, env = process.env) {
	const detected = detectTestDatabase(backendDir, env);
	const backend = {
		url: detected.url ? maskUrl(detected.url) : null,
		source: detected.source,
		error: detected.error
	};
	const custom = customUrl.trim();
	if (custom) {
		const problem = checkTestDatabaseUrl(custom);
		return {
			backend,
			effective: maskUrl(custom),
			usingCustom: true,
			error: problem ?? void 0
		};
	}
	const problem = detected.url ? checkTestDatabaseUrl(detected.url) : null;
	return {
		backend,
		effective: backend.url,
		usingCustom: false,
		error: detected.error ?? problem ?? void 0
	};
}
/** Run summaries in one JSON file (the app's userData folder), newest last. */
var HistoryStore = class {
	file;
	limit;
	constructor(file, limit = 100) {
		this.file = file;
		this.limit = limit;
	}
	list() {
		if (!(0, node_fs.existsSync)(this.file)) return [];
		try {
			const data = JSON.parse((0, node_fs.readFileSync)(this.file, "utf8"));
			return Array.isArray(data) ? data : [];
		} catch {
			return [];
		}
	}
	add(run) {
		const runs = [...this.list(), run].slice(-this.limit);
		this.write(runs);
		return runs;
	}
	clear() {
		this.write([]);
	}
	write(runs) {
		(0, node_fs.mkdirSync)((0, node_path.dirname)(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		(0, node_fs.writeFileSync)(tmp, JSON.stringify(runs, null, 2));
		(0, node_fs.renameSync)(tmp, this.file);
	}
};
// src/main/node-path.ts
/**
* The `node` that runs the suites. Inside Electron, process.execPath is Electron itself, so we look on
* PATH; an app opened from the Dock gets a short PATH, so on macOS/Linux we also ask the login shell.
*/
function findNode(env = process.env, platform = process.platform) {
	const exe = platform === "win32" ? "node.exe" : "node";
	for (const dir of (env.PATH ?? "").split(node_path.delimiter)) {
		if (!dir) continue;
		const candidate = (0, node_path.join)(dir, exe);
		try {
			(0, node_fs.accessSync)(candidate, node_fs.constants.X_OK);
			return candidate;
		} catch {}
	}
	if (platform === "win32") return null;
	const shell = env.SHELL || "/bin/sh";
	const res = (0, node_child_process.spawnSync)(shell, ["-lc", "command -v node"], {
		encoding: "utf8",
		timeout: 5e3
	});
	const found = res.stdout?.trim().split("\n").pop();
	return res.status === 0 && found ? found : null;
}
// src/main/lines.ts
/** Splits a byte stream into whole lines; a trailing partial line waits for the next chunk or `flush()`. */
var LineSplitter = class {
	rest = "";
	push(chunk) {
		const parts = (this.rest + chunk).split(/\r?\n/);
		this.rest = parts.pop() ?? "";
		return parts;
	}
	flush() {
		const rest = this.rest;
		this.rest = "";
		return rest ? [rest] : [];
	}
};
/** Keeps the last `size` items. */
var Tail = class {
	size;
	items = [];
	constructor(size) {
		this.size = size;
	}
	push(...values) {
		this.items.push(...values);
		if (this.items.length > this.size) this.items.splice(0, this.items.length - this.size);
	}
	values() {
		return [...this.items];
	}
};
// src/main/results.ts
var SKIPPED = /* @__PURE__ */ new Set([
	"pending",
	"skipped",
	"todo",
	"disabled"
]);
/**
* Turns a Jest/Vitest JSON report into the app's result model. Paths become relative to `packageDir`.
* A file that failed before running any test (syntax error, failed import) counts as one failure.
*/
function parseReport(json, suite, packageDir) {
	const report = json ?? {};
	if (!Array.isArray(report.testResults)) throw new Error("not a Jest/Vitest JSON report (no testResults)");
	const counts = {
		total: 0,
		passed: 0,
		failed: 0,
		skipped: 0
	};
	const files = [];
	const failures = [];
	for (const file of report.testResults) {
		const path = (0, node_path.relative)(packageDir, file.name).split("\\").join("/");
		const tests = file.assertionResults ?? [];
		let failed = 0;
		for (const t of tests) if (t.status === "passed") counts.passed++;
		else if (SKIPPED.has(t.status)) counts.skipped++;
		else {
			counts.failed++;
			failed++;
			failures.push({
				file: path,
				ancestors: t.ancestorTitles ?? [],
				title: t.title,
				messages: t.failureMessages ?? []
			});
		}
		counts.total += tests.length;
		if (file.status === "failed" && failed === 0) {
			counts.total++;
			counts.failed++;
			failed = 1;
			failures.push({
				file: path,
				ancestors: [],
				title: "(the test file failed to run)",
				messages: file.message ? [file.message] : []
			});
		}
		const durationMs = file.startTime && file.endTime && file.endTime >= file.startTime ? file.endTime - file.startTime : tests.reduce((sum, t) => sum + (t.duration ?? 0), 0);
		files.push({
			path,
			status: failed ? "failed" : "passed",
			durationMs: Math.round(durationMs),
			tests: tests.length,
			failed
		});
	}
	files.sort((a, b) => a.path.localeCompare(b.path));
	return {
		counts,
		files,
		failures
	};
}
/** Status of a suite from its exit code and parsed counts. */
function suiteStatus(exitCode, counts) {
	return exitCode === 0 && counts.failed === 0 ? "passed" : "failed";
}
// src/main/suites.ts
/**
* The suites the app can run. The commands match scripts/testiny.mjs (keep the two in step), except that
* each one writes a Jest-compatible JSON report instead of JUnit. The renderer only ever sends an id from
* this list; it never sends a command.
*/
var SUITES = [
	{
		id: "backend-unit",
		label: "Backend unit",
		cwd: "backend",
		defaultSelected: true
	},
	{
		id: "frontend-unit",
		label: "Frontend unit",
		cwd: "frontend",
		defaultSelected: true
	},
	{
		id: "backend-e2e",
		label: "Backend e2e",
		cwd: "backend",
		needs: "PostgreSQL with a *_test database (TEST_DATABASE_URL or <DB_NAME>_test)",
		defaultSelected: false
	},
	{
		id: "backend-security",
		label: "Backend security",
		cwd: "backend",
		needs: "PostgreSQL with a *_test database (TEST_DATABASE_URL or <DB_NAME>_test)",
		defaultSelected: false
	}
];
var JEST = ["--experimental-vm-modules", "./node_modules/jest/bin/jest.js"];
var E2E = [
	"--config",
	"./test/jest-e2e.config.js",
	"--runInBand"
];
function isSuiteId(value) {
	return typeof value === "string" && SUITES.some((s) => s.id === value);
}
function suiteInfo(id) {
	const info = SUITES.find((s) => s.id === id);
	if (!info) throw new Error(`Unknown suite: ${id}`);
	return info;
}
/** The command for one suite; `report` is the JSON file it writes. */
function suiteCommand(id, repoRoot, report) {
	const cwd = (0, node_path.join)(repoRoot, suiteInfo(id).cwd);
	const jestJson = ["--json", `--outputFile=${report}`];
	switch (id) {
		case "backend-unit": return {
			cwd,
			args: [...JEST, ...jestJson]
		};
		case "backend-e2e": return {
			cwd,
			args: [
				...JEST,
				...E2E,
				"--testPathIgnorePatterns",
				"security",
				...jestJson
			]
		};
		case "backend-security": return {
			cwd,
			args: [
				...JEST,
				...E2E,
				"test/security",
				...jestJson
			]
		};
		case "frontend-unit": return {
			cwd,
			args: [
				"./node_modules/vitest/vitest.mjs",
				"run",
				"--reporter=default",
				"--reporter=json",
				`--outputFile.json=${report}`
			]
		};
	}
}
// src/main/runner.ts
/** Runs suites one after another (e2e and security share the test database), streaming their output. */
var Runner = class {
	options;
	child = null;
	cancelled = false;
	running = false;
	pending = [];
	timer = null;
	constructor(options) {
		this.options = options;
	}
	get isRunning() {
		return this.running;
	}
	start(ids) {
		if (this.running) return {
			ok: false,
			error: "A run is already in progress."
		};
		if (!ids.length) return {
			ok: false,
			error: "Select at least one suite."
		};
		if (!this.options.nodePath) return {
			ok: false,
			error: "Node.js was not found on PATH. Install Node 24+ or start the app from a terminal."
		};
		this.running = true;
		this.cancelled = false;
		this.runAll([...new Set(ids)]);
		return { ok: true };
	}
	/** Stops the current suite (its whole process tree) and skips the rest. */
	cancel() {
		if (!this.running) return;
		this.cancelled = true;
		if (this.child) killTree(this.child);
	}
	async runAll(ids) {
		const startedAt = /* @__PURE__ */ new Date();
		const results = [];
		for (const id of ids) this.options.events.status({
			suite: id,
			status: "queued"
		});
		for (const id of ids) {
			const result = this.cancelled ? cancelledResult(id, "Skipped: the run was cancelled.") : await this.runSuite(id);
			results.push(result);
			this.options.events.status({
				suite: id,
				status: result.status
			});
			this.options.events.suiteResult(result);
		}
		this.flushLogs();
		const git = gitInfo(this.options.repoRoot);
		const summary = {
			id: (0, node_crypto.randomUUID)(),
			startedAt: startedAt.toISOString(),
			finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
			branch: git.branch,
			commit: git.commit,
			suites: results.map(({ suite, status, counts, durationMs }) => ({
				suite,
				status,
				counts,
				durationMs
			}))
		};
		this.running = false;
		this.child = null;
		this.options.events.runFinished(summary);
	}
	runSuite(id) {
		const { repoRoot, tmpDir, nodePath } = this.options;
		(0, node_fs.mkdirSync)(tmpDir, { recursive: true });
		const report = (0, node_path.join)(tmpDir, `${id}-${Date.now()}.json`);
		const { cwd, args } = suiteCommand(id, repoRoot, report);
		const tail = new Tail(40);
		const started = Date.now();
		this.options.events.status({
			suite: id,
			status: "running"
		});
		const extra = this.options.suiteEnv?.(id) ?? { env: {} };
		this.log({
			suite: id,
			stream: "system",
			text: `$ node ${args.join(" ")}   (in ${cwd})`
		});
		if (extra.note) this.log({
			suite: id,
			stream: "system",
			text: extra.note
		});
		if (!(0, node_fs.existsSync)((0, node_path.join)(cwd, "node_modules"))) {
			const error = `${cwd}/node_modules is missing: run "npm install" there first.`;
			this.log({
				suite: id,
				stream: "system",
				text: error
			});
			return Promise.resolve(errorResult(id, error, null, 0));
		}
		return new Promise((resolve) => {
			const child = (0, node_child_process.spawn)(nodePath, args, {
				cwd,
				env: {
					...process.env,
					...extra.env,
					FORCE_COLOR: "1",
					CI: "1"
				},
				detached: process.platform !== "win32",
				stdio: [
					"ignore",
					"pipe",
					"pipe"
				]
			});
			this.child = child;
			for (const stream of ["stdout", "stderr"]) {
				const splitter = new LineSplitter();
				const source = child[stream];
				source.setEncoding("utf8");
				source.on("data", (chunk) => {
					const lines = splitter.push(chunk);
					tail.push(...lines);
					for (const text of lines) this.log({
						suite: id,
						stream,
						text
					});
				});
				source.on("end", () => {
					for (const text of splitter.flush()) this.log({
						suite: id,
						stream,
						text
					});
				});
			}
			let settled = false;
			const finish = (exitCode, spawnError) => {
				if (settled) return;
				settled = true;
				this.child = null;
				const durationMs = Date.now() - started;
				let result;
				if (spawnError) result = errorResult(id, `Could not start node: ${spawnError.message}`, null, durationMs);
				else if (this.cancelled) result = cancelledResult(id, "Cancelled.", exitCode, durationMs);
				else result = this.readReport(id, report, cwd, exitCode, durationMs, tail.values());
				(0, node_fs.rmSync)(report, { force: true });
				this.log({
					suite: id,
					stream: "system",
					text: `${id}: ${result.status} in ${(durationMs / 1e3).toFixed(1)} s (exit ${exitCode ?? "–"})`
				});
				resolve(result);
			};
			child.on("error", (err) => finish(null, err));
			child.on("close", (code) => finish(code));
		});
	}
	readReport(id, report, cwd, exitCode, durationMs, tail) {
		if (!(0, node_fs.existsSync)(report)) return errorResult(id, `No report was written (exit ${exitCode ?? "–"}). Last output:\n${tail.join("\n")}`, exitCode, durationMs);
		try {
			const parsed = parseReport(JSON.parse((0, node_fs.readFileSync)(report, "utf8")), id, (0, node_fs.realpathSync)(cwd));
			return {
				suite: id,
				status: suiteStatus(exitCode, parsed.counts),
				durationMs,
				exitCode,
				...parsed
			};
		} catch (err) {
			return errorResult(id, `Could not read the report: ${err.message}`, exitCode, durationMs);
		}
	}
	log(line) {
		this.pending.push(line);
		this.timer ??= setTimeout(() => this.flushLogs(), this.options.logIntervalMs ?? 50);
	}
	flushLogs() {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (!this.pending.length) return;
		const lines = this.pending;
		this.pending = [];
		this.options.events.log(lines);
	}
};
var EMPTY = {
	total: 0,
	passed: 0,
	failed: 0,
	skipped: 0
};
function errorResult(suite, error, exitCode, durationMs) {
	return {
		suite,
		status: "error",
		counts: EMPTY,
		durationMs,
		files: [],
		failures: [],
		exitCode,
		error
	};
}
function cancelledResult(suite, error, exitCode = null, durationMs = 0) {
	return {
		suite,
		status: "cancelled",
		counts: EMPTY,
		durationMs,
		files: [],
		failures: [],
		exitCode,
		error
	};
}
/** Stops a process and everything it started (Jest/Vitest worker processes). */
function killTree(child) {
	if (!child.pid) return;
	if (process.platform === "win32") {
		(0, node_child_process.spawn)("taskkill", [
			"/pid",
			String(child.pid),
			"/T",
			"/F"
		], { stdio: "ignore" });
		return;
	}
	const signal = (sig) => {
		try {
			process.kill(-child.pid, sig);
		} catch {}
	};
	signal("SIGTERM");
	setTimeout(() => {
		if (child.exitCode === null && child.signalCode === null) signal("SIGKILL");
	}, 3e3).unref();
}
function gitInfo(cwd) {
	const git = (...args) => {
		const res = (0, node_child_process.spawnSync)("git", args, {
			cwd,
			encoding: "utf8",
			timeout: 5e3
		});
		return res.status === 0 ? res.stdout.trim() || null : null;
	};
	return {
		branch: git("rev-parse", "--abbrev-ref", "HEAD"),
		commit: git("rev-parse", "--short", "HEAD")
	};
}
// src/main/settings.ts
var DEFAULT_SETTINGS = {
	theme: "light",
	showLogsOnStart: true,
	showResultsOnFinish: true,
	testDatabaseUrl: ""
};
/** Keeps only known keys with values of the right type; anything else is dropped. */
function sanitizeSettings(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return {};
	const v = value;
	const out = {};
	if (v.theme === "light" || v.theme === "dark") out.theme = v.theme;
	if (typeof v.showLogsOnStart === "boolean") out.showLogsOnStart = v.showLogsOnStart;
	if (typeof v.showResultsOnFinish === "boolean") out.showResultsOnFinish = v.showResultsOnFinish;
	if (typeof v.testDatabaseUrl === "string") {
		const url = v.testDatabaseUrl.trim();
		if (url === "" || checkTestDatabaseUrl(url) === null) out.testDatabaseUrl = url;
	}
	return out;
}
/** The app's preferences in one JSON file next to the history. */
var SettingsStore = class {
	file;
	constructor(file) {
		this.file = file;
	}
	get() {
		if (!(0, node_fs.existsSync)(this.file)) return { ...DEFAULT_SETTINGS };
		try {
			return {
				...DEFAULT_SETTINGS,
				...sanitizeSettings(JSON.parse((0, node_fs.readFileSync)(this.file, "utf8")))
			};
		} catch {
			return { ...DEFAULT_SETTINGS };
		}
	}
	/** Applies the valid part of `patch` and returns the full settings. */
	update(patch) {
		const next = {
			...this.get(),
			...sanitizeSettings(patch)
		};
		(0, node_fs.mkdirSync)((0, node_path.dirname)(this.file), { recursive: true });
		const tmp = `${this.file}.tmp`;
		(0, node_fs.writeFileSync)(tmp, JSON.stringify(next, null, 2));
		(0, node_fs.renameSync)(tmp, this.file);
		return next;
	}
};
// src/main/index.ts
if (process.env.TEST_RUNNER_USER_DATA) electron.app.setPath("userData", process.env.TEST_RUNNER_USER_DATA);
/** The repository root: test-runner/ sits next to backend/ and frontend/. */
var repoRoot = (0, node_path.resolve)(electron.app.getAppPath(), "..");
var history = new HistoryStore((0, node_path.join)(electron.app.getPath("userData"), "history.json"));
var settings = new SettingsStore((0, node_path.join)(electron.app.getPath("userData"), "settings.json"));
var BACKGROUND = {
	light: "#f9f9f9",
	dark: "#0b0b0b"
};
/** The theme drives prefers-color-scheme in the window, so the CSS and charts follow it. */
function applyTheme(theme) {
	electron.nativeTheme.themeSource = theme;
	if (window && !window.isDestroyed()) window.setBackgroundColor(BACKGROUND[theme]);
}
var window = null;
var send = (channel, payload) => {
	if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
};
var backendDir = (0, node_path.join)(repoRoot, "backend");
var DB_SUITES = ["backend-e2e", "backend-security"];
/** The e2e suites get the database from Settings; empty leaves the choice to the backend (backend/.env). */
function suiteEnv(id) {
	if (!DB_SUITES.includes(id)) return { env: {} };
	const custom = settings.get().testDatabaseUrl;
	if (custom) return {
		env: { TEST_DATABASE_URL: custom },
		note: `Test database (from Settings): ${maskUrl(custom)}`
	};
	const info = databaseInfo(backendDir, "");
	return {
		env: {},
		note: `Test database (${info.backend.source}): ${info.effective ?? "Testcontainers"}`
	};
}
var runner = new Runner({
	repoRoot,
	suiteEnv,
	tmpDir: (0, node_path.join)(electron.app.getPath("temp"), "campussport-test-runner"),
	nodePath: findNode(),
	events: {
		log: (lines) => send("run:log", lines),
		status: (event) => send("run:status", event),
		suiteResult: (result) => send("run:suite-result", result),
		runFinished: (summary) => {
			history.add(summary);
			send("run:finished", summary);
		}
	}
});
function createWindow() {
	const { theme } = settings.get();
	applyTheme(theme);
	window = new electron.BrowserWindow({
		width: 1320,
		height: 860,
		minWidth: 980,
		minHeight: 620,
		title: "CampusSport – Tests",
		backgroundColor: BACKGROUND[theme],
		show: false,
		webPreferences: {
			preload: (0, node_path.join)(__dirname, "../preload/index.js"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false
		}
	});
	window.once("ready-to-show", () => window?.show());
	window.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//.test(url)) electron.shell.openExternal(url);
		return { action: "deny" };
	});
	window.webContents.on("will-navigate", (event) => event.preventDefault());
	if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
	else window.loadFile((0, node_path.join)(__dirname, "../renderer/index.html"));
}
electron.ipcMain.handle("suites:list", () => SUITES);
electron.ipcMain.handle("run:start", (_event, ids) => {
	if (!Array.isArray(ids) || !ids.every(isSuiteId)) return {
		ok: false,
		error: "Unknown suite."
	};
	return runner.start(ids);
});
electron.ipcMain.handle("run:cancel", () => runner.cancel());
electron.ipcMain.handle("history:list", () => history.list());
electron.ipcMain.handle("history:clear", () => history.clear());
electron.ipcMain.handle("settings:get", () => settings.get());
electron.ipcMain.handle("database:info", () => databaseInfo(backendDir, settings.get().testDatabaseUrl));
electron.ipcMain.handle("database:backend-url", () => detectTestDatabase(backendDir).url);
electron.ipcMain.handle("settings:set", (_event, patch) => {
	const next = settings.update(patch);
	applyTheme(next.theme);
	return next;
});
electron.app.whenReady().then(() => {
	createWindow();
	electron.app.on("activate", () => {
		if (electron.BrowserWindow.getAllWindows().length === 0) createWindow();
	});
});
electron.app.on("before-quit", () => runner.cancel());
electron.app.on("window-all-closed", () => {
	if (process.platform !== "darwin") electron.app.quit();
});
