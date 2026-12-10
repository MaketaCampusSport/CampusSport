# CampusSport tests in Testiny

This folder connects CampusSport to [Testiny](https://www.testiny.io) in two ways:

1. **Test cases** — `test-cases.csv` holds 77 cases for the nine test categories of the lab, in English. `frontend-ro.csv` holds 40 of them that can be done in the browser, in Romanian, as click-by-click steps. You import each once, and again after it changes.
2. **Automated results** — `npm run test:testiny` runs the automated suites and uploads their results as automation runs.

## The nine categories

| Lab category | Folder in Testiny (from the CSV) | Cases | Automated source in Testiny | Where the automated tests live |
|---|---|---|---|---|
| Functional | `Functional` > Positive, Negative, Boundary values, Requirements-based, Exploratory, End-to-end (automated) | 37 | `backend-unit`, `backend-e2e`, `frontend-unit`; the end-to-end case runs in `browser-compat` | `backend/src/**/*.spec.ts`, `backend/test/app.e2e-spec.ts`, `frontend/src/**/*.test.ts(x)`, `frontend/e2e/booking.spec.ts` |
| Performance | `Performance` | 4 | `performance-k6` | `backend/k6/*.js` |
| Security | `Security` | 8 | `backend-security` | `backend/test/security.e2e-spec.ts` |
| Penetration | `Penetration` | 5 | manual (OWASP ZAP, Burp); the automated scan case runs with `npm run test:zap` | `testing/zap/` |
| Usability | `Usability` | 5 | manual (with participants) | `frontend/src/test/a11y.test.tsx` covers part of accessibility |
| Platform compatibility | `Compatibility` | 5 | `browser-compat` | `frontend/e2e/smoke.spec.ts` and `booking.spec.ts` on Chromium, Firefox, WebKit, Pixel 7, iPhone 14 |
| Regression | `Regression` | 4 | all sources: rerun and compare two runs | — |
| User acceptance (UAT) | `User acceptance (UAT)` | 4 | manual | — |
| Disaster recovery (DR) | `Disaster recovery (DR)` | 5 | manual (on a test server) | `ansible/roles/backups` |

## 1. Import the test cases

1. Create an account at testiny.io and a project, for example **CampusSport** with the key `CS`.
2. Open the project, go to **Test cases**, open the **⋯** menu above the folder list and choose **Import** > **CSV** > **Import from CSV**.
3. Select `testing/testiny/test-cases.csv`.
4. In the import dialog check the settings:
   - columns `folder`, `title`, `precondition`, `steps`, `expected_result` are mapped to the fields with the same names;
   - `priority` is mapped to the **Priority** field and `type` to the **Type** field (both predefined custom fields). If Testiny says a value is not allowed, click **Fix automatically**, or first add the values under **Settings** > **Custom fields**: Priority `High`, `Medium`, `Low`; Type `Functional`, `Negative`, `Boundary`, `Requirements`, `Exploratory`, `Performance`, `Security`, `Penetration`, `Usability`, `Compatibility`, `Regression`, `Acceptance`, `Disaster recovery`;
   - **Steps Delimiter**: `numbered` (each case has steps `1.`, `2.`, … and one expected result per step);
   - **Folder Separator**: `>`;
   - **Convert Markdown**: on (the default).
5. Look at the preview: a case should show its steps one by one, each with its own expected result. Then click **Import**.

If the preview shows the steps as one block of text, the delimiter was not detected: set it to `numbered` by hand.

**Importing again does not update cases.** With **Detect Existing By** `folder & title`, Testiny skips every case that already exists with the same folder and title ("No new test cases found"). To replace the cases with a new version of the CSV:

1. In **Test cases**, create a folder such as `Archive <date>` and drag the nine top-level folders into it. Existing test runs keep their results, because they stay linked to the archived cases.
2. Import the CSV as above. The preview should now show 77 new test cases.
3. After checking the new cases, delete the archive folder, or keep it for the old run history.

Deleting the old folders instead of archiving them also works, but may remove those cases from earlier test runs. Do not set **Detect Existing By** to `off` while the old cases are still there: every case would be imported a second time.

### How a case is written

- **Precondition** starts with a **Description**: what the case tests, which requirement or rule it covers (FR-xx, NFR-xx, BR, rule values) and why it matters. Then come the **Preconditions** (how to start the app, which accounts are signed in, which data to prepare, because the seed creates no bookings) and the **Test data**.
- **Steps** follow one order: record the starting state, perform the action, check the effect in a second place (another user's screen, the admin panel, the quota, the audit log), then clean up so the next case starts from a known state.
- **Expected result** has exactly one numbered result per step, naming what the screen shows (the app's English labels in quotes) or the HTTP status and error `code` for API steps.
- Cases that need the worker (waiting-list offers, no-shows) say so: they need Redis and `npm run dev:all`. Times in the cases are facility time (Europe/Chisinau).

To change the cases, edit the CSV in a spreadsheet and save it as CSV (UTF-8), then replace them as described above, or edit them directly in Testiny.

### Frontend cases in Romanian

`frontend-ro.csv` holds 40 cases for testers who work only in the browser, written in Romanian as click-by-click steps ("Deschide pagina …", "Apasă butonul „Intră”", "Completează câmpul „Email” cu …"). They are the cases of `test-cases.csv` that can be done in the web app; API calls, terminal commands, server and recovery steps are left out (browser developer tools are still used). Labels are quoted exactly as the app shows them in Romanian, so set the app language to Română before testing.

Import it the same way as `test-cases.csv`, with the same mapping and settings. Its cases go into their own top-level folder `Frontend (RO)` (Funcțional, Securitate, Utilizabilitate, Compatibilitate), so they never collide with the English cases.

## 2. Run the manual categories

1. In Testiny open **Test runs** > **New test run**, name it (for example `Lab 9 - Security`) and add the cases of one folder.
2. Start the app: `npm install && npm run setup && npm run dev` (see `INSTALL.md`). The example accounts, all with the password from `backend/README.md`, are:

   | Role | Email |
   |---|---|
   | student | `ion.popescu@student.example.edu` |
   | teacher | `maria.ionescu@example.edu` |
   | admin | `andrei.rusu@example.edu` |
   | external | `ana.rusu@example.com` |

3. Follow the steps of each case and set the result (Passed, Failed, Blocked) in Testiny. Add a comment or a screenshot for a failure.

## 3. Upload the automated results

### One-time setup

1. In Testiny, create an API key (your profile menu > **API keys** > create one with write access to the project).
2. Put the key and the project in your shell. Do not write them in a file that git tracks.

   ```bash
   export TESTINY_API_KEY=<your key>
   ```

   ```bash
   export TESTINY_PROJECT=CS
   ```

   On Windows (cmd) use `set NAME=value` instead of `export`.

3. Install the browsers for the compatibility tests (once):

   ```bash
   npm --prefix frontend exec -- playwright install chromium firefox webkit
   ```

### Run and upload

```bash
npm run test:testiny
```

The desktop test runner (`npm run test:app`, see `test-runner/README.md`) can do the same for the unit, e2e and security suites: set the project and API key in its Settings, then press **Upload to Testiny** after a run, or switch on automatic upload.

This runs every suite, writes one JUnit file per suite to `reports/junit/` and uploads each file with the Testiny CLI (`npx @testiny/cli automation --project … --source … --junit …`). The upload also happens when tests fail, so failures are visible in Testiny. The results appear in the project under **Automation**, one source per suite.

The two steps can be run apart, and for chosen suites only:

```bash
npm run test:report
```

```bash
npm run test:report -- backend-security browser-compat
```

```bash
npm run testiny:upload
```

| Suite / source | What it runs | Needs |
|---|---|---|
| `backend-unit` | Jest unit and controller tests | nothing |
| `backend-e2e` | whole API on a real database | PostgreSQL: `backend/.env` or `TEST_DATABASE_URL` (a database ending in `_test`) |
| `backend-security` | SQL injection, XSS, tokens, roles, cookies, rate limiting | same as `backend-e2e` |
| `frontend-unit` | Vitest + MSW | nothing |
| `browser-compat` | Playwright smoke tests and the end-to-end booking test on 5 browser profiles, against the mock server | Playwright browsers installed, port 5173 free or already serving `npm run dev:mock` |
| `performance-k6` | 3 load tests; one test per threshold | see below; not part of the default run |

### Performance tests

They need [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`brew install k6` on macOS) and a running app.

```bash
npm run dev
```

```bash
npm --prefix backend run k6:prepare -- 100
```

```bash
npm run test:report -- performance-k6
```

```bash
npm --prefix backend run k6:cleanup
```

`page-load` (100 users on the main page) needs only the web app; the other two need the users made by `k6:prepare`. A step whose requirement is missing is reported as skipped.

### From GitHub Actions (optional)

Add `TESTINY_API_KEY` as a repository secret and `TESTINY_PROJECT` as a repository variable, then add a step after the tests:

```yaml
- run: node scripts/testiny.mjs all backend-unit frontend-unit
  env:
    TESTINY_API_KEY: ${{ secrets.TESTINY_API_KEY }}
    TESTINY_PROJECT: ${{ vars.TESTINY_PROJECT }}
```

## Good to know

- **Plans.** Importing and running manual cases works on Testiny's free plan (up to 3 people). The Automation page may need the trial or a paid plan; if the upload is refused for that reason, the manual part still works.
- **Two sets of cases.** The upload creates its own automated test cases in Testiny, grouped by source. They are not linked to the imported manual cases; the table at the top says which source belongs to which category.
- **Regression.** Upload a run before a change and one after it, then compare the two runs of the same source in Testiny.
- **Security headers and CORS** are set in `backend/src/main.ts`, outside the e2e test pipeline, so they are a manual case (`Security` > "Security headers and CORS").
- **Penetration and disaster-recovery cases** change or stop a system. Run them only on a test installation you own.
