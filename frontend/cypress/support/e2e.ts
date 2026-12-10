// Loaded before every spec. Custom commands shared by the specs live here.

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Opens a sign-in page in Romanian and signs in with email and password. */
      signIn(email: string, password?: string, path?: string): Chainable<void>;
    }
  }
}

// The demo accounts of the mock server (src/mocks/session.ts) share this password.
const PASSWORD = 'parola123';

Cypress.Commands.add('signIn', (email, password = PASSWORD, path = '/login') => {
  cy.visit(path);
  cy.get('input[type="email"]').type(email);
  cy.get('input[type="password"]').type(password, { log: false });
  cy.contains('button', /^Intră$/).click();
});

export {};
