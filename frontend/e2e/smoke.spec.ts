import { expect, test } from '@playwright/test';
import { ADMIN, signIn, STUDENT, trackErrors } from './helpers';

test.describe('member app', () => {
  test('student signs in and reaches every main page', async ({ page }) => {
    const errors = trackErrors(page);
    await signIn(page, '/login', STUDENT);
    await expect(page).toHaveURL(/\/user\/?$/);
    await expect(page.getByText('Salut, Andrei')).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Navigare principală' });
    await nav.getByRole('link', { name: 'Caută' }).click();
    await expect(page).toHaveURL(/\/user\/search/);
    await nav.getByRole('link', { name: 'Rezervări' }).click();
    await expect(page).toHaveURL(/\/user\/bookings/);
    await expect(page.getByRole('heading', { name: 'Rezervări' }).first()).toBeVisible();
    await nav.getByRole('link', { name: 'Profil' }).click();
    await expect(page).toHaveURL(/\/user\/profile/);
    await expect(page.getByText(STUDENT)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the session survives a reload', async ({ page }) => {
    await signIn(page, '/login', STUDENT);
    await expect(page).toHaveURL(/\/user\/?$/);
    await page.reload();
    await expect(page).toHaveURL(/\/user\/?$/);
    await expect(page.getByText('Salut, Andrei')).toBeVisible();
  });

  test('a wrong password shows an error and stays on the login page', async ({ page }) => {
    await signIn(page, '/login', STUDENT, 'gresita-123');
    await expect(page.getByText('Emailul sau parola nu sunt corecte.')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('a signed-out visitor is sent to the login page', async ({ page }) => {
    await page.goto('/user/bookings');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Intră', exact: true })).toBeVisible();
  });

  test('the layout has no horizontal scrolling', async ({ page }) => {
    await signIn(page, '/login', STUDENT);
    await expect(page.getByText('Salut, Andrei')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe('admin panel', () => {
  test('admin signs in and opens the users page', async ({ page }) => {
    const errors = trackErrors(page);
    await signIn(page, '/admin/login', ADMIN);
    await expect(page).toHaveURL(/\/admin\/?$/);
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Utilizatori' }).first()).toBeVisible();
    await expect(page.getByText(STUDENT).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a student cannot open the admin panel', async ({ page }) => {
    await signIn(page, '/login', STUDENT);
    await expect(page).toHaveURL(/\/user\/?$/);
    await page.goto('/admin/users');
    await expect(page.getByText(STUDENT)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Utilizatori' })).toHaveCount(0);
  });
});
