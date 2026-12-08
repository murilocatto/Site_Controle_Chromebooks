import { expect, test } from '@playwright/test';

test.describe('Slice 1 - Auth Gate & Responsive Login UI', () => {
  test('renders clean login screen above fold with zero console errors, no overflow, and blocks localStorage bypass', async ({
    page,
    viewport,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // Attempt legacy localStorage session forgery and reload
    await page.evaluate(() => {
      localStorage.setItem(
        'anglo_ti_session_user',
        JSON.stringify({ email: 'attacker@evil.com', name: 'Fake Admin', role: 'admin' })
      );
    });
    await page.reload();

    await expect(page.getByRole('heading', { name: 'Anglo ChromeControl' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();
    await expect(page.getByText(/Preencher acesso/i)).toHaveCount(0);
    await expect(page.getByText(/Criar conta/i)).toHaveCount(0);
    await expect(page.getByText(/Cadastre-se/i)).toHaveCount(0);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/001[–-]500|001 a 500|CB-001|CAR-001/);

    // Verify legacy forgeable session key was scrubbed
    const scrubbed = await page.evaluate(() => localStorage.getItem('anglo_ti_session_user'));
    expect(scrubbed).toBeNull();

    // Verify primary submit button fits cleanly above the initial viewport fold
    const submitBtn = page.getByRole('button', { name: /Entrar no sistema/i });
    const box = await submitBtn.boundingBox();
    expect(box).not.toBeNull();
    if (box && viewport) {
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    // Verify password toggle and "Esqueci minha senha" meet >= 44px touch targets
    const toggleBtn = page.getByRole('button', { name: /Mostrar senha/i });
    const toggleBox = await toggleBtn.boundingBox();
    expect(toggleBox).not.toBeNull();
    if (toggleBox) {
      expect(toggleBox.width).toBeGreaterThanOrEqual(44);
      expect(toggleBox.height).toBeGreaterThanOrEqual(44);
    }

    const forgotBtn = page.getByRole('button', { name: /Esqueci minha senha/i });
    const forgotBox = await forgotBtn.boundingBox();
    expect(forgotBox).not.toBeNull();
    if (forgotBox) {
      expect(forgotBox.width).toBeGreaterThanOrEqual(44);
      expect(forgotBox.height).toBeGreaterThanOrEqual(44);
    }

    // Verify live computed font-family matches tailwind.config.js system-ui stack (no unloaded webfont)
    const computedFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(computedFont).not.toContain('Plus Jakarta Sans');
    expect(computedFont.toLowerCase()).toContain('system-ui');

    // Verify no horizontal overflow at active viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('transitions to Recuperar senha, validates invalid email, preserves 44px touch targets & zero overflow, and returns to login', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    await page.getByRole('button', { name: /Esqueci minha senha/i }).click();
    await expect(page.getByRole('heading', { name: 'Recuperar senha' })).toBeVisible();

    const sendResetBtn = page.getByRole('button', { name: /Enviar link de recuperação/i });
    const backBtn = page.getByRole('button', { name: /Voltar ao login/i });

    const sendBox = await sendResetBtn.boundingBox();
    expect(sendBox).not.toBeNull();
    if (sendBox) {
      expect(sendBox.width).toBeGreaterThanOrEqual(44);
      expect(sendBox.height).toBeGreaterThanOrEqual(44);
    }

    const backBox = await backBtn.boundingBox();
    expect(backBox).not.toBeNull();
    if (backBox) {
      expect(backBox.width).toBeGreaterThanOrEqual(44);
      expect(backBox.height).toBeGreaterThanOrEqual(44);
    }

    // Submit empty / invalid email -> cleanly displays pt-BR validation alert
    await page.getByLabel(/E-mail institucional/i).fill('email-invalido');
    await sendResetBtn.click();

    await expect(page.getByRole('alert')).toHaveText(/Informe um e-mail institucional válido\./i);
    await expect(page.getByRole('heading', { name: 'Recuperar senha' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    // Return cleanly to login
    await backBtn.click();
    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    const overflowAfterBack = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflowAfterBack).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
