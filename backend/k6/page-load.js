// Lab 2.1.2 "Test de încărcare a paginii principale": 100 simultaneous users open the web app.
// Run: k6 run k6/page-load.js            (the app must be running: npm run dev, or a deployed URL)
//      k6 run -e WEB_URL=https://campussport.example k6/page-load.js
// The Vite dev server is slower than a production build; for real numbers use `npm run build && npm run preview`.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { summary } from './summary.js';

const WEB = (__ENV.WEB_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');

export const options = {
  vus: 100,
  duration: '30s',
  thresholds: {
    http_req_duration: ['p(95)<2000'], // NFR-01
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const home = http.get(`${WEB}/`);
  check(home, {
    'main page 200': (r) => r.status === 200,
    'main page is the app shell': (r) => String(r.body).includes('id="root"'),
  });
  const login = http.get(`${WEB}/login`);
  check(login, { 'login page 200': (r) => r.status === 200 });
  sleep(1);
}

export const handleSummary = summary('performance: main page load, 100 users');
