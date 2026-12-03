#!/usr/bin/env node
// Runs the ZAP automation plan testing/zap/campussport.yaml headless against a running CampusSport.
//
//   npm run test:zap            (start the app first: npm run dev)
//   npm run test:zap -- --gui   same plan in a ZAP window that stays open: Sites tree, History, Alerts
//
// It signs in as the scanning user, passes the access token to ZAP and writes the reports to reports/zap/.
// Exit code: 0 no Medium/High alert, 1 High alert or error, 2 Medium alerts only (record a decision for each).
//
// Environment (all optional):
//   ZAP_API_URL       API origin                  default http://localhost:3000
//   ZAP_WEB_URL       web app origin              default http://localhost:5173
//   ZAP_EMAIL         scanning user (a student)   default the seeded example student
//   ZAP_PASSWORD                                  default the seed's example password
//   ZAP_SCAN_MINUTES  active scan time limit      default the token lifetime minus 3 minutes
//   ZAP_PATH          zap.sh / zap.bat            default the usual install location, else zap.sh on PATH
//   ZAP_PORT          ZAP's own proxy port        default 8099, so a ZAP window open on 8080 can stay open
//   ZAP_ALLOW_REMOTE  true to scan a host other than localhost (needs written permission)
// The guide is testing/zap/README.md.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const plan = join(root, 'testing', 'zap', 'campussport.yaml');
const reportDir = join(root, 'reports', 'zap');

const env = process.env;
const apiUrl = (env.ZAP_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const webUrl = (env.ZAP_WEB_URL || 'http://localhost:5173').replace(/\/+$/, '');
// Seeded example student (backend/src/database/seeds/example-data.ts, EXAMPLE_PASSWORD).
const email = env.ZAP_EMAIL || 'ion.popescu@student.example.edu';
const password = env.ZAP_PASSWORD || 'parola123';
const port = env.ZAP_PORT || '8099';
const gui = process.argv.includes('--gui');

function fail(message) {
  console.error(`zap-scan: ${message}`);
  process.exit(1);
}

function isLocal(url) {
  const host = new URL(url).hostname;
  return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost') || host.endsWith('.test');
}

function findZap() {
  if (env.ZAP_PATH) return env.ZAP_PATH;
  const candidates = {
    darwin: ['/Applications/ZAP.app/Contents/Java/zap.sh'],
    win32: ['C:\\Program Files\\ZAP\\Zed Attack Proxy\\zap.bat', 'C:\\Program Files (x86)\\ZAP\\Zed Attack Proxy\\zap.bat'],
    linux: ['/usr/share/zaproxy/zap.sh', '/opt/zaproxy/zap.sh', '/snap/bin/zaproxy'],
  }[process.platform] ?? [];
  return candidates.find((p) => existsSync(p)) ?? (process.platform === 'win32' ? 'zap.bat' : 'zap.sh');
}

for (const url of [apiUrl, webUrl]) {
  if (!isLocal(url) && env.ZAP_ALLOW_REMOTE !== 'true') {
    fail(`${url} is not a local address. The active scan attacks the target and writes data; ` +
      'set ZAP_ALLOW_REMOTE=true only for a test installation you have written permission to scan.');
  }
}

const health = await fetch(`${apiUrl}/health`).catch(() => null);
if (!health?.ok) fail(`the API does not answer at ${apiUrl}/health. Start it first (npm run dev).`);

const login = await fetch(`${apiUrl}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (!login.ok) fail(`sign-in as ${email} failed with ${login.status}: ${await login.text()}`);
const session = await login.json();
if (session.user?.role !== 'student') {
  console.warn(`zap-scan: the scanning user's role is ${session.user?.role}, the test case expects a student.`);
}

const tokenMinutes = Math.floor((session.expires_in ?? 900) / 60);
const scanMinutes = Number(env.ZAP_SCAN_MINUTES || Math.max(1, tokenMinutes - 3));
if (scanMinutes >= tokenMinutes) {
  console.warn(`zap-scan: the access token expires after ${tokenMinutes} min; requests after that get 401. ` +
    'For a longer scan raise JWT_ACCESS_TTL_SECONDS in backend/.env and restart the API.');
}

mkdirSync(reportDir, { recursive: true });
// A separate ZAP home, so this run works while the ZAP window is open and leaves no session behind.
const home = mkdtempSync(join(tmpdir(), 'campussport-zap-'));
const zap = findZap();
console.log(`zap-scan: ${zap}\n  API ${apiUrl}, web ${webUrl}, user ${email}, active scan up to ${scanMinutes} min\n  reports in ${reportDir}`);

// ZAP resolves ${VAR} only in some plan fields (not URL regexes or numbers), so the placeholders are filled here.
// The filled plan holds the token: it lives in the temporary home and is deleted with it.
const values = {
  CS_API_URL: apiUrl,
  CS_WEB_URL: webUrl,
  CS_AUTH_TOKEN: session.access_token,
  CS_SCAN_MINUTES: String(scanMinutes),
  CS_REPORT_DIR: reportDir,
};
const filledPlan = join(home, 'campussport.yaml');
writeFileSync(
  filledPlan,
  readFileSync(plan, 'utf8').replace(/\$\{(CS_[A-Z_]+)\}/g, (match, name) => values[name] ?? fail(`unknown placeholder ${match} in ${plan}`)),
  { mode: 0o600 },
);

if (gui) {
  console.log('zap-scan: opening a ZAP window; the plan runs in it and the window stays open. ' +
    'The temporary ZAP home is deleted when you close it: File > Persist Session... first to keep the session.');
}
const child = spawn(zap, [...(gui ? [] : ['-cmd']), '-dir', home, '-port', port, '-autorun', filledPlan], {
  stdio: gui ? 'ignore' : 'inherit',
  shell: process.platform === 'win32',
});
child.on('error', (err) => {
  rmSync(home, { recursive: true, force: true });
  fail(`cannot start ZAP (${zap}): ${err.message}. Install it or set ZAP_PATH.`);
});
child.on('exit', (code) => {
  rmSync(home, { recursive: true, force: true });
  if (gui) {
    console.log(`zap-scan: ZAP closed. Reports: ${reportDir}`);
    process.exit(0);
  }
  const meaning = { 0: 'no Medium or High alert', 1: 'High alert or plan error', 2: 'Medium alerts: record a fix/accept decision for each' };
  console.log(`zap-scan: exit ${code} (${meaning[code] ?? 'see the output above'}). Reports: ${reportDir}`);
  process.exit(code ?? 1);
});
