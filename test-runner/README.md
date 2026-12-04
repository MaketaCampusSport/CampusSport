# CampusSport test runner

A desktop app (Electron + React) that runs the repository's test suites, shows their output live and draws the results.

- **Suites:** backend unit (Jest), frontend unit (Vitest), backend e2e and backend security (Jest, they need PostgreSQL with a `*_test` database, see `CLAUDE.md`).
- **Results tab:** totals, a pass/fail bar per suite with the run time split by suite, the failing tests with their messages, the time per folder (`modules/auth`, `test`, …), how many files fall in each duration range, and the 15 slowest test files. A suite filter at the top scopes all of it. While a run is going on, **Live progress** shows the test files finished per suite (also as a thin bar in the sidebar), counted from Jest's `PASS`/`FAIL` and Vitest's `✓`/`❯` lines, out of the file count of that suite's last run.
- **Logs tab:** the live output with its colours, filters by suite, text search, stderr only, copy. It keeps the last 20,000 lines.
- **History tab:** a status grid (one cell per suite and run, the last 40), pass rate, duration and test count per run (one line per suite), failed tests per run, **flaky tests** (tests that failed in some runs and passed in others, ranked by failure rate, with the ones failing in every run listed apart), and a table of past runs with the git commit. The history lives in the app's user-data folder (`history.json`, last 100 runs). Each entry keeps the suite's file count and up to 200 failing test names (`file › describe › title`); entries written before that are skipped by the flaky-test list.
- **Settings tab:** dark mode (light is the default; the moon/sun button in the sidebar switches it too), and whether to open the Logs tab when a run starts and the Results tab when it finishes. Saved in `settings.json` next to the history.
- **Test database:** by default the e2e and security suites use the database the backend picks itself: `TEST_DATABASE_URL` if it is set, otherwise `<DB_NAME>_test` from `backend/.env` (`DATABASE_URL`, or `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME`), the same rule as `backend/test/e2e-setup.ts`. The sidebar and Settings show which one, with the password hidden. Turn off "Use the backend's database" to enter another URL. The field starts from the backend's URL, and the app passes your URL to those suites as `TEST_DATABASE_URL`. Only PostgreSQL URLs whose database name ends in `_test` are accepted, because the suites reset the schema. A custom URL is stored in `settings.json`, password included.

- **Testiny:** every run also writes `reports/junit/<suite>.xml`, the same files `npm run test:report` writes. **Upload to Testiny** on the Results tab sends the last run's finished suites (passed or failed; not error or cancelled) with `npx @testiny/cli automation`, one automation source per suite, as `scripts/testiny.mjs` does. Its output appears in Logs. In Settings you set the project (for example `CS`) and the API key, and can switch on **Upload results after every run** (off by default). The key is encrypted with the system keychain (Electron `safeStorage`) in `testiny-key.bin` next to the history. It is never in `settings.json` and never shown again. Without values in the app, `TESTINY_PROJECT` and `TESTINY_API_KEY` from the shell are used. The first upload downloads the Testiny CLI through npx, so it needs the network.

## Use

```bash
npm --prefix test-runner install   # once; Electron itself (about 100 MB) downloads on the first launch
npm run test:app                   # from the repository root
```

`backend/` and `frontend/` need their own `node_modules` (`npm run install:all`). The app runs the suites with the `node` on your PATH (Node 24+), not with Electron's own runtime. When it is opened from a launcher with a short PATH, it asks the login shell where `node` is.

## How it works

- `src/main/suites.ts`: the four suites and their commands. They mirror `scripts/testiny.mjs`, JUnit files in `reports/junit/` included. They also write a Jest/Vitest JSON report to a temporary file, which the app reads for its charts. Keep the two in step.
- `src/main/runner.ts`: runs the selected suites one after another (e2e and security reset the same test schema), streams stdout and stderr to the window in 50 ms batches, then reads the report. A suite that wrote no report (a crash, the database is down) is marked **error** with its exit code and last output. Cancel stops the whole process group, workers included (`taskkill /T` on Windows).
- `src/main/results.ts`: turns the report into counts, files and failures. Jest and Vitest share the `testResults[].assertionResults[]` shape. A file that failed to load counts as one failure.
- `src/main/history.ts`: the run history file.
- `src/main/progress.ts`: recognizes a finished test file in the output, for live progress, and builds the failing-test ids the history keeps.
- `src/renderer/src/analysis.ts`: the chart data (time per folder, duration ranges, flaky tests); pure and tested.
- `src/main/database.ts`: finds the backend's test database (mirrors `backend/test/e2e-setup.ts` and `src/config/configuration.ts`; keep them in step). Only masked URLs go to the window, except when it asks for the backend's URL to fill the field.
- `src/main/testiny.ts` and `testiny-config.ts`: the upload (same command as `scripts/testiny.mjs`) and the project/key storage. `TEST_RUNNER_TESTINY_CLI` points the upload at a stub script instead of npx, for scripted checks.
- `src/main/settings.ts`: the settings file. The main process keeps only known keys with valid values and sets `nativeTheme.themeSource`, so the window's `prefers-color-scheme` follows the chosen theme rather than the system's.
- `src/preload/index.ts`: the only bridge to the window (`window.testRunner`). The window can send only suite ids from the fixed list, never a command. It runs with `contextIsolation`, `sandbox` and a `default-src 'self'` CSP.
- `src/renderer/`: the React UI. Charts use Recharts with the dataviz palette (one fixed colour per suite, separate light and dark steps that follow the system theme).

## Commands (in `test-runner/`)

```bash
npm run dev         # the app with hot reload
npm run build       # bundle into out/
npm start           # run the built bundle
npm run typecheck
npm test            # Vitest: report parsing, history, progress lines, chart analysis, settings, test database detection, Testiny upload and key storage, suites, runner (with fake Jest/Vitest scripts)
```
