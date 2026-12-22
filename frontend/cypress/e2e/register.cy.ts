// Automated UI test of the "Cont nou" form on /login (POST /auth/register).
// A registered account lives only until the next page load, so each test stays on one page.
import { STUDENT } from '../support/users';

describe('create account', () => {
  beforeEach(() => {
    cy.visit('/login');
    cy.get('[aria-label="Autentificare sau cont nou"]').contains('[role="radio"]', 'Cont nou').click();
  });

  it('keeps the button disabled until name, email and password are valid', () => {
    const submit = () => cy.contains('button', 'Trimite codul');
    submit().should('be.disabled');

    cy.field('Nume complet').type('I');
    cy.field('Email').type('ioana.test@student.usv.ro');
    cy.field('Parolă').type('Parola2026');
    submit().should('be.disabled'); // the name has one character

    cy.field('Nume complet').type('oana Test');
    submit().should('be.enabled');

    cy.field('Email').clear().type('ioana.test');
    submit().should('be.disabled'); // not an email address

    cy.field('Email').clear().type('ioana.test@student.usv.ro');
    cy.field('Parolă').clear().type('scurta1');
    submit().should('be.disabled'); // 7 characters, the minimum is 8

    cy.field('Parolă').type('2');
    submit().should('be.enabled');
  });

  it('refuses an email that already has an account', () => {
    cy.field('Nume complet').type('Andrei Dublură');
    cy.field('Email').type(STUDENT.email);
    cy.field('Telefon').type('0740 000 001'); // the demo address is outside the university domains
    cy.field('Parolă').type('Parola2026');
    cy.contains('button', 'Trimite codul').click();

    cy.contains('[role="alert"]', 'Există deja un cont cu acest email.').should('be.visible');
    cy.location('pathname').should('eq', '/login');
  });

  it('creates a student account and opens the home page with a full quota', () => {
    cy.field('Nume complet').type('Ioana Test');
    cy.field('Email').type('ioana.test@student.usv.ro');
    cy.field('Parolă').type('Parola2026');
    cy.contains('Vei avea cont de student.').should('be.visible');
    cy.contains('label', 'Telefon').should('not.exist');
    cy.contains('button', 'Trimite codul').click();

    cy.field('Codul din email').type('123456'); // the demo code
    cy.contains('button', 'Creează contul').click();

    cy.location('pathname').should('match', /^\/user\/?$/);
    cy.contains('h1', 'Salut, Ioana').should('be.visible');
    cy.get('[aria-label="Intrări rămase în luna curentă"]')
      .should('contain', 'din 4 intrări rămase')
      .find('[role="progressbar"]')
      .should('have.attr', 'aria-label', '4 din 4 intrări rămase');
  });
});
