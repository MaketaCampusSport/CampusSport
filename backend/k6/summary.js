// Shared end-of-test summary: the usual text on the console and, when JUNIT_OUT is set
// (scripts/testiny.mjs sets it), a JUnit file with one test per threshold for Testiny.
import { jUnit, textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

export function summary(name) {
  return (data) => {
    const out = { stdout: textSummary(data, { indent: ' ', enableColors: true }) };
    if (__ENV.JUNIT_OUT) out[__ENV.JUNIT_OUT] = jUnit(data, { name });
    return out;
  };
}
