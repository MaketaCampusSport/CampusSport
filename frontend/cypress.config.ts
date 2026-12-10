import { defineConfig } from 'cypress';

// Automated UI tests with Cypress (lab 11). They run against the mock server
// (`npm run cy:server`, MSW in the browser) on its own port, so no backend is needed
// and a running `npm run dev` on 5173 is left alone.
const port = Number(process.env.CYPRESS_PORT ?? 5175);

export default defineConfig({
  e2e: {
    baseUrl: `http://127.0.0.1:${port}`,
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',
    // The member app is a phone layout (iPhone 14 Pro Max size).
    viewportWidth: 430,
    viewportHeight: 932,
    video: false,
    screenshotOnRunFailure: true,
  },
});
