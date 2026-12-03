# ZAP scan

Automates the Testiny case **Penetration > "Automated scan of the web app and API"** with the [ZAP Automation Framework](https://www.zaproxy.org/docs/automate/automation-framework/). The other Penetration cases (IDOR, brute force, file upload, production endpoints) stay manual; use the ZAP window for them.

> Scan only a test installation you are allowed to attack. The active scan sends thousands of requests and writes data (bookings, waiting list, profile changes). Afterwards reset the example data with `npm run db:setup` in `backend/`.

## Run

1. Install ZAP 2.17 or newer (`brew install --cask zap` on macOS).
2. Start the app: `npm run dev` (API `:3000`, web `:5173`). The database must be migrated and seeded (`npm run setup` once).
3. From the repository root:

   ```bash
   npm run test:zap
   ```

The script `scripts/zap-scan.mjs` signs in as the seeded student, starts ZAP headless with its own temporary home on port 8099 (a ZAP window on 8080 can stay open), runs [`campussport.yaml`](campussport.yaml) and writes the HTML and JSON report to `reports/zap/` (git-ignored). Attach the HTML report to the Testiny run.

| Exit code | Meaning | Test case |
| --- | --- | --- |
| 0 | no Medium or High alert | passed |
| 1 | a High alert, or the plan failed | failed |
| 2 | Medium alerts only | record a decision (fix or accept) for each, then mark it |

## What the plan does

1. **Replacer** adds `Authorization: Bearer <token>` to every API request. The web app keeps its token in memory, so ZAP cannot pick it up from a browser.
2. **OpenAPI import** from `/api/docs-json`: every operation appears in the Sites tree (expected result 1).
3. **Spider** of the web app for two minutes, then the **passive scan**.
4. **Active scan** of the API: one thread, 220 ms between requests, because the API allows 300 requests per minute per user; faster, the alerts would describe the rate limiter.
5. Short summary on stdout, the reports, and the exit code.

Left out of the active scan, by design:

- `/auth/*`: 5 requests per minute; the scan would collect only 429s or sign itself out. Brute force is its own manual case.
- `/me` (exact path): `DELETE /me` anonymises the scanning account.
- `/stream/*`: server-sent events keep the connection open.
- `/admin/*`: the scanning user is a student, so every admin route answers 403; `backend-security` already checks that.

## Options

All optional environment variables:

| Variable | Default |
| --- | --- |
| `ZAP_API_URL`, `ZAP_WEB_URL` | `http://localhost:3000`, `http://localhost:5173` |
| `ZAP_EMAIL`, `ZAP_PASSWORD` | the seeded student, `parola123` |
| `ZAP_SCAN_MINUTES` | the access token's lifetime minus 3 minutes (12 with the default 15-minute token) |
| `ZAP_PATH` | `/Applications/ZAP.app/Contents/Java/zap.sh` on macOS, the usual install folders elsewhere, else `zap.sh` on `PATH` |
| `ZAP_PORT` | `8099` |
| `ZAP_ALLOW_REMOTE` | not set: the script refuses a host other than localhost, `*.localhost` or `*.test` |

The token is not refreshed during the scan. For a complete active scan (it can take an hour at this pace) set `JWT_ACCESS_TTL_SECONDS=7200` in `backend/.env`, restart the API and run `ZAP_SCAN_MINUTES=110 npm run test:zap`.

The Vite dev server does not send the production security headers (Caddy and `backend/src/main.ts` do). To judge headers, scan the container stack: `ZAP_API_URL=http://localhost ZAP_WEB_URL=http://localhost npm run test:zap` with the URL your `.env` serves.

## Open the plan in the ZAP window

The plan has placeholders (`${CS_API_URL}`, `${CS_WEB_URL}`, `${CS_AUTH_TOKEN}`, `${CS_SCAN_MINUTES}`, `${CS_REPORT_DIR}`) that the script fills in, because ZAP resolves variables only in some fields. To use it in the window, save a copy outside the repository with the placeholders replaced (a fresh token from `POST /api/v1/auth/login`), then File → Automation → load that copy. Don't commit a copy: it holds a token.

## If ZAP does not open on macOS

The client add-on runs `firefox -headless -CreateProfile zap-client-profile` at startup, and ZAP waits for it. If that hangs (the ZAP log stops after "Initializing Retest"), quit ZAP, end the leftover processes and open Firefox once normally:

```bash
pkill -f 'firefox -headless -CreateProfile zap-client-profile'; pkill -f 'zap-2.17.1.jar'
```
