// Automated UI test of the member app: sign-in form, then the whole booking flow
// (FR-09 to FR-13). The mock server keeps its data in the page's memory, so a test
// never reloads the page after signing in.
import { STUDENT as STUDENT_USER } from '../support/users';

const STUDENT = STUDENT_USER.email;

describe('sign-in page', () => {
  beforeEach(() => {
    cy.visit('/login');
  });

  it('keeps the button disabled until both fields are filled', () => {
    cy.contains('button', /^Intră$/).should('be.disabled');
    cy.get('input[type="email"]').type(STUDENT);
    cy.contains('button', /^Intră$/).should('be.disabled');
    cy.get('input[type="password"]').type('parola123');
    cy.contains('button', /^Intră$/).should('be.enabled');
  });

  it('shows an error for a wrong password and stays on the page', () => {
    cy.signIn(STUDENT, 'gresita-123');
    cy.contains('Emailul sau parola nu sunt corecte.').should('be.visible');
    cy.location('pathname').should('eq', '/login');
  });
});

describe('booking flow', () => {
  it('student books a slot, sees the QR ticket and cancels the booking', () => {
    cy.signIn(STUDENT);
    cy.location('pathname').should('match', /^\/user\/?$/);
    cy.contains('Salut, Andrei').should('be.visible');

    // Step 1 of 3: court and time. Tomorrow, so the slot is in the future
    // and the cancellation is still free (more than 2 hours ahead).
    cy.get('nav[aria-label="Navigare principală"]').contains('a', 'Caută').click();
    cy.location('pathname').should('eq', '/user/search');
    cy.get('[aria-label="Alege ziua"] button').eq(1).click().should('have.attr', 'aria-pressed', 'true');
    cy.get('[aria-label^="Sloturi orare pentru"]').contains('button', 'Liber').click();
    cy.contains('button', 'Selectat').should('have.attr', 'aria-pressed', 'true');
    cy.contains('button', /^Continuă$/).click();

    // Step 2 of 3: confirm.
    cy.location('pathname').should('match', /^\/user\/book\//);
    cy.contains('h1', 'Confirmă').should('be.visible');
    cy.contains('button', 'Confirmă rezervarea').click();

    // Step 3 of 3: the ticket with the QR code; its label carries the booking code.
    cy.contains('h1', 'GATA!').should('be.visible');
    cy.get('[aria-label^="Cod QR rezervare "]')
      .should('be.visible')
      .invoke('attr', 'aria-label')
      .then((label) => {
        const code = String(label).replace('Cod QR rezervare ', '');
        expect(code).to.not.equal('');
        cy.wrap(code).as('code');
      });
    cy.contains('button', /^Gata$/).click();

    // The booking is listed as active under "Viitoare".
    cy.location('pathname').should('eq', '/user/bookings');
    cy.get<string>('@code').then((code) => {
      cy.contains('li', code).as('row');
      cy.get('@row').contains('Confirmată').should('be.visible');

      // Cancel it: the entry returns to the quota and the booking moves to the history.
      cy.get('@row').contains('button', 'Anulează').click();
      cy.contains('[role="dialog"]', 'Anulezi rezervarea?').should('be.visible');
      cy.contains('button', 'Da, anulează').click();
      cy.contains('Rezervare anulată. Intrarea a fost restituită.').should('be.visible');
      cy.contains('li', code).should('not.exist');

      cy.contains('[role="tab"]', 'Istoric').click();
      cy.contains('li', code).should('be.visible').and('contain', 'Anulată');
    });
  });
});
