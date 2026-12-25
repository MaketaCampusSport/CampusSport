import { expect, test } from '@playwright/test';
import { signIn, STUDENT, trackErrors } from './helpers';

// Automated end-to-end test of the main member flow (FR-09 to FR-13): a student signs in,
// books a free slot, gets the QR ticket, finds the booking in the list and cancels it.
// The mock server keeps its data in the page's memory, so the test never reloads the page.
test.describe('booking flow', () => {
  test('student books a slot and cancels it', async ({ page }) => {
    const errors = trackErrors(page);
    await signIn(page, '/login', STUDENT);
    await expect(page).toHaveURL(/\/user\/?$/);

    // Step 1 of 3: court and time. Tomorrow, so that every slot is in the future
    // and the cancellation is still free (more than 2 hours ahead).
    const nav = page.getByRole('navigation', { name: 'Navigare principală' });
    await nav.getByRole('link', { name: 'Caută' }).click();
    await expect(page).toHaveURL(/\/user\/search/);
    await page.getByRole('group', { name: 'Alege ziua' }).getByRole('button').nth(1).click();

    const slots = page.getByRole('group', { name: /^Sloturi orare pentru / });
    await slots.getByRole('button', { name: /Liber/ }).first().click();
    await expect(slots.getByRole('button', { name: /Selectat/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Continuă', exact: true }).click();

    // Step 2 of 3: confirm.
    await expect(page).toHaveURL(/\/user\/book\//);
    await expect(page.getByRole('heading', { name: 'Confirmă', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Confirmă rezervarea' }).click();

    // Step 3 of 3: the ticket with the signed QR code.
    await expect(page.getByRole('heading', { name: 'GATA!' })).toBeVisible();
    const qr = page.getByLabel(/^Cod QR rezervare /);
    await expect(qr).toBeVisible();
    const code = ((await qr.getAttribute('aria-label')) ?? '').replace('Cod QR rezervare ', '');
    expect(code).not.toBe('');
    await page.getByRole('button', { name: 'Gata', exact: true }).click();

    // The booking is listed as active under "Viitoare".
    await expect(page).toHaveURL(/\/user\/bookings/);
    const row = page.getByRole('listitem').filter({ hasText: code });
    await expect(row).toBeVisible();
    await expect(row.getByText('Confirmată')).toBeVisible();

    // Cancel it: the entry goes back to the quota and the booking moves to the history.
    await row.getByRole('button', { name: 'Anulează' }).click();
    await expect(page.getByRole('dialog', { name: 'Anulezi rezervarea?' })).toBeVisible();
    await page.getByRole('button', { name: 'Da, anulează' }).click();
    await expect(page.getByText('Rezervare anulată. Intrarea a fost restituită.')).toBeVisible();
    await expect(row).toHaveCount(0);

    await page.getByRole('tab', { name: 'Istoric' }).click();
    await expect(row).toBeVisible();
    await expect(row.getByText('Anulată')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
