import type { Page } from '@playwright/test';

// The demo accounts of the mock server (src/mocks/session.ts); they all share MOCK_PASSWORD.
export const PASSWORD = 'parola123';
export const STUDENT = 'andrei.popescu@student.univ.example';
export const ADMIN = 'maria.ionescu@univ.example';

export async function signIn(page: Page, path: string, email: string, password = PASSWORD) {
  await page.goto(path);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Parolă').fill(password);
  await page.getByRole('button', { name: 'Intră', exact: true }).click();
}

/** Uncaught page errors fail the test: a browser that cannot run the bundle shows up here. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
