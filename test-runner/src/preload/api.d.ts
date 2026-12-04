import type { TestRunnerApi } from '../shared/types';

declare global {
  interface Window {
    testRunner: TestRunnerApi;
  }
}
