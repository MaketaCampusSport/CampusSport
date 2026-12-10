// Automated UI test of the waiting list (FR-27): a student joins the list for a slot
// taken by someone else, finds the entry under Bookings and leaves it.
// The mock data resets on every page load, so the test moves only through in-app links.
import { STUDENT } from '../support/users';

describe('waiting list', () => {
  it('student joins the waiting list for a taken slot and leaves it', () => {
    cy.signIn(STUDENT.email);
    cy.contains('h1', 'Salut, Andrei').should('be.visible');

    // Football tomorrow: the busiest courts, and every slot is still in the future.
    cy.contains('button', 'Fotbal').click();
    cy.location().should((l) => {
      expect(l.pathname).to.eq('/user/search');
      expect(l.search).to.contain('sport=s-fotbal');
    });
    cy.get('[aria-label="Alege ziua"] button').eq(1).click().should('have.attr', 'aria-pressed', 'true');

    // Only six slots per court are shown at first: open the rest, then pick a taken slot.
    cy.get('[aria-label^="Sloturi orare pentru"]').should('have.length.at.least', 1);
    cy.get('main button').filter(':contains("Mai multe ore")').each(($b) => cy.wrap($b).click());
    cy.contains('main button', 'Mai multe ore').should('not.exist');
    cy.get('[aria-label^="Sloturi orare pentru"]').contains('button', 'Listă de așteptare').click();

    cy.contains('button', 'Intră pe lista de așteptare').should('be.enabled').click();
    cy.contains('[role="status"]', 'Ești pe lista de așteptare')
      .should('be.visible')
      .and('contain', 'Vei primi o notificare dacă locul devine disponibil.');
    cy.contains('button', 'Intră pe lista de așteptare').should('be.disabled');

    // The entry is listed above the bookings, and can be left.
    cy.get('nav[aria-label="Navigare principală"]').contains('a', 'Rezervări').click();
    cy.location('pathname').should('eq', '/user/bookings');
    cy.get('section[aria-labelledby="waitlist-title"]').within(() => {
      cy.contains('h2', /liste de așteptare/i).should('be.visible');
      cy.get('li').should('have.length', 1).and('contain', 'În așteptare');
      cy.contains('button', 'Renunță').click();
    });
    cy.get('section[aria-labelledby="waitlist-title"]').should('not.exist');
  });
});
