import { expect, test } from '@playwright/test';

test.describe('Adversarial E2E - Auth Gate, Input Hardening & Responsive Integrity', () => {
  test('blocks forged storage keys, validates invalid credentials cleanly, and preserves zero overflow + 44px touch targets', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // Inject forged legacy session + legacy plaintext fallback payload
    await page.evaluate(() => {
      localStorage.setItem(
        'anglo_ti_session_user',
        JSON.stringify({ email: 'root@evil.local', name: 'Attacker', role: 'admin' })
      );
      localStorage.setItem(
        'anglo_fallback_state',
        JSON.stringify({ equipments: [{ id: 'CB-999' }], assignments: [], history: [] })
      );
    });
    await page.reload();

    // Must remain locked behind login screen and scrub legacy session
    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();
    const forgedSession = await page.evaluate(() =>
      localStorage.getItem('anglo_ti_session_user')
    );
    expect(forgedSession).toBeNull();

    // No hardcoded demo button or leaked credentials in DOM
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/Preencher acesso/i);
    expect(bodyText).not.toMatch(/SENHA-LEGADA@/i);

    // Attempt short password submission -> stays on login without unhandled errors
    await page.getByLabel(/E-mail institucional/i).fill('invalido@anglo.local');
    await page.getByLabel(/^Senha$/i).fill('123');
    await page.getByRole('button', { name: /Entrar no sistema/i }).click();

    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();

    // Touch target >= 44px on primary submit button
    const submitBox = await page
      .getByRole('button', { name: /Entrar no sistema/i })
      .boundingBox();
    expect(submitBox).not.toBeNull();
    if (submitBox) {
      expect(submitBox.height).toBeGreaterThanOrEqual(44);
    }

    // Zero horizontal overflow
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
