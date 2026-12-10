// Automated UI test of the Profile page: language, theme, notification preferences, sign-out.
import { STUDENT } from '../support/users';

describe('profile and preferences', () => {
  beforeEach(() => {
    cy.signIn(STUDENT.email);
    cy.get('nav[aria-label="Navigare principală"]').contains('a', 'Profil').click();
    cy.contains('h1', 'Profil').should('be.visible');
  });

  it('switches the interface to English and keeps it after a reload', () => {
    // "Limba mesajelor" has the same two options, so the selector names the group.
    cy.get('[role="radiogroup"][aria-label="Limbă"]').contains('[role="radio"]', 'English').click();

    cy.get('html').should('have.attr', 'lang', 'en');
    cy.contains('h1', 'Profile').should('be.visible');
    cy.get('nav[aria-label="Main navigation"]').within(() => {
      for (const item of ['Home', 'Search', 'Bookings', 'Profile']) cy.contains('a', item).should('be.visible');
    });
    cy.contains('button', 'Sign out').should('be.visible');
    cy.window().its('localStorage').invoke('getItem', 'cs-lang').should('eq', 'en');

    cy.reload();
    cy.contains('h1', 'Profile').should('be.visible');
    cy.get('[role="radiogroup"][aria-label="Language"]')
      .contains('[role="radio"]', 'English')
      .should('have.attr', 'aria-checked', 'true');
  });

  it('switches between the dark and the light theme', () => {
    const theme = () => cy.get('[role="radiogroup"][aria-label="Aspect"]');

    theme().contains('[role="radio"]', 'Întunecat').click();
    cy.get('html').should('have.attr', 'data-theme', 'dark');
    cy.window().its('localStorage').invoke('getItem', 'cs-theme').should('eq', 'dark');

    theme().contains('[role="radio"]', 'Luminos').click();
    cy.get('html').should('have.attr', 'data-theme', 'light');
    cy.window().its('localStorage').invoke('getItem', 'cs-theme').should('eq', 'light');
  });

  it('saves a notification preference', () => {
    cy.field('SMS').should('have.attr', 'aria-checked', 'false').click();
    cy.contains('Preferințele au fost salvate.').should('be.visible');
    cy.field('SMS').should('have.attr', 'aria-checked', 'true');
  });

  it('signs out and protects the member pages again', () => {
    cy.contains('button', 'Deconectare').click();
    cy.location('pathname').should('eq', '/login');
    cy.contains('h1', 'Intră în CampusSport').should('be.visible');

    cy.visit('/user/bookings');
    cy.location('pathname').should('eq', '/login');
  });
});
