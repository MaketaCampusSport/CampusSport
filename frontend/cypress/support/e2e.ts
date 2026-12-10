// Loaded before every spec. Custom commands shared by the specs live here.
import { PASSWORD } from './users';

declare global {
  namespace Cypress {
    interface Chainable {
      /** Opens a sign-in page in Romanian and signs in with email and password. */
      signIn(email: string, password?: string, path?: string): Chainable<void>;
      /** The form control bound to the label with exactly this text (label `for` → control id). */
      field(label: string): Chainable<JQuery<HTMLElement>>;
    }
  }
}

Cypress.Commands.add('signIn', (email, password = PASSWORD, path = '/login') => {
  cy.visit(path);
  cy.get('input[type="email"]').type(email);
  cy.get('input[type="password"]').type(password, { log: false });
  cy.contains('button', /^Intră$/).click();
});

Cypress.Commands.add('field', (label) => {
  const exact = new RegExp(`^${Cypress._.escapeRegExp(label)}$`);
  return cy
    .contains('label', exact)
    .invoke('attr', 'for')
    .then((id) => cy.get(`[id="${id}"]`));
});

export {};
