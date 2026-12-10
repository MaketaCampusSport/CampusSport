// Automated UI tests of the admin panel: access, user management, rules, check-in and
// the emergency block. The panel needs a desktop width (min 1100 px). The mock data
// resets on every page load, so after signing in the tests use the sidebar links.
import { ADMIN, STUDENT } from '../support/users';

const openFromSidebar = (label: string, heading: string) => {
  cy.get('nav[aria-label="Navigare principală"]').contains('a', label).click();
  cy.contains('h1', heading).should('be.visible');
};

describe('admin panel', () => {
  beforeEach(() => {
    cy.viewport(1280, 900);
  });

  it('a student who signs in at /admin/login is told the account has no admin rights', () => {
    cy.signIn(STUDENT.email, undefined, '/admin/login');
    cy.contains('[role="status"]', 'Cont fără drepturi de administrator')
      .should('be.visible')
      .and('contain', `Ești autentificat ca ${STUDENT.name}. Intră cu un cont de administrator.`);
    cy.location('pathname').should('eq', '/admin/login');

    cy.visit('/admin');
    cy.location('pathname').should('match', /^\/user\/?$/);
  });

  describe('signed in as administrator', () => {
    beforeEach(() => {
      cy.signIn(ADMIN.email, undefined, '/admin/login');
      cy.location('pathname').should('match', /^\/admin\/?$/);
      cy.contains('h1', 'Panou').should('be.visible');
    });

    it('validates the new user form', () => {
      openFromSidebar('Utilizatori', 'Utilizatori');
      cy.contains('button', 'Adaugă utilizator').click();
      cy.contains('[role="dialog"]', 'Utilizator nou').within(() => {
        cy.field('Nume complet').type('X');
        cy.field('Email').type('x@univ.example');
        cy.field('Parolă').type('Parola2026');
        cy.contains('button', 'Creează contul').click();
        cy.contains('[role="alert"]', 'Numele trebuie să aibă cel puțin 2 caractere.').should('be.visible');
      });
      cy.contains('[role="dialog"]', 'Utilizator nou').should('be.visible');
    });

    it('creates a user, finds it with the search box and deletes it', () => {
      const name = 'Tudor Cypress';
      openFromSidebar('Utilizatori', 'Utilizatori');

      cy.contains('button', 'Adaugă utilizator').click();
      cy.contains('[role="dialog"]', 'Utilizator nou').within(() => {
        cy.field('Nume complet').type(name);
        cy.field('Email').type('tudor.cypress@univ.example');
        cy.field('Rol').select('Profesor');
        cy.field('Parolă').type('Parola2026');
        cy.contains('button', 'Creează contul').click();
      });
      cy.contains(`Contul lui ${name} a fost creat.`).should('be.visible');
      cy.get('[role="dialog"]').should('not.exist');

      cy.get('input[type="search"]').type('cypress');
      cy.get(`[aria-label="Editează ${name}"]`).should('be.visible');
      cy.get('[aria-label^="Editează "]').should('have.length', 1);

      cy.get(`[aria-label="Șterge ${name}"]`).click();
      cy.contains('[role="dialog"]', `Ștergi contul lui ${name}?`).within(() => {
        cy.contains('button', /^Șterge$/).click();
      });
      cy.contains(`Contul lui ${name} a fost șters.`).should('be.visible');
      cy.contains('Niciun utilizator găsit').should('be.visible');
    });

    it('changes a booking rule and saves it', () => {
      openFromSidebar('Reguli', 'Reguli');
      cy.contains('button', /^Salvează$/).should('be.disabled');

      cy.field('Cota lunară de rezervări').should('have.value', '4').clear().type('6');
      cy.contains('button', /^Salvează$/).should('be.enabled').click();
      cy.contains('Regulile au fost salvate').should('be.visible');

      cy.field('Cota lunară de rezervări').should('have.value', '6');
      cy.contains('button', /^Salvează$/).should('be.disabled');
    });

    it('refuses an invalid QR code at check-in', () => {
      openFromSidebar('Check-in', 'Check-in la intrare');
      cy.contains('Rezultatul verificării apare aici.').should('be.visible');
      cy.contains('button', 'Verifică').should('be.disabled');

      cy.field('Conținutul codului QR').type('abc');
      cy.contains('button', 'Verifică').click();
      cy.contains('[role="alert"]', 'Acces refuzat')
        .should('be.visible')
        .and('contain', 'Codul QR nu este valid sau nu este pentru azi.');
    });

    it('blocks a court in an emergency and unblocks it', () => {
      const court = 'Teren fotbal 1';
      cy.get(`[aria-label="Blochează ${court} de urgență"]`).click();
      cy.contains('[role="dialog"]', `Blochează ${court} de urgență`).within(() => {
        cy.field('Motiv').find('option:selected').should('have.text', 'Țeavă spartă');
        cy.contains('button', 'Blochează acum').click();
      });

      // The toast also counts cancelled bookings, which depend on the day: check the title only.
      cy.contains(`${court} a fost blocată`).should('be.visible');
      cy.contains('[role="status"]', `${court} este blocată de urgență`)
        .should('contain', 'Țeavă spartă')
        .contains('button', 'Deblochează')
        .click();

      // The banner goes away and the court can be blocked again. (The "a fost deblocată"
      // toast is not checked: from this banner it never shows, see GHID-TESTARE.md.)
      cy.contains('[role="status"]', `${court} este blocată de urgență`).should('not.exist');
      cy.get(`[aria-label="Blochează ${court} de urgență"]`).should('be.visible');
    });
  });
});
