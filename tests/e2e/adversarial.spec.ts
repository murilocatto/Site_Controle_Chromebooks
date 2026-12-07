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

  test('enters recovery view on recovery hash without mounting workspace, rejects invalid passwords, and cleans hash on cancel', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#type=recovery&access_token=fake');

    await expect(page.getByRole('heading', { name: 'Definir nova senha' })).toBeVisible();

    // Never mount authenticated workspace
    await expect(page.getByRole('navigation', { name: /Navegação principal/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Minha Conta/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Sair/i })).toHaveCount(0);

    const saveBtn = page.getByRole('button', { name: /Salvar nova senha/i });
    const cancelBtn = page.getByRole('button', { name: /Cancelar e voltar ao login/i });
    const toggleNewPw = page.getByRole('button', { name: /Mostrar nova senha/i });
    const toggleConfirmPw = page.getByRole('button', { name: /Mostrar confirmação de senha/i });

    for (const btn of [saveBtn, cancelBtn, toggleNewPw, toggleConfirmPw]) {
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }

    const newPwInput = page.getByLabel(/^Nova senha$/i);
    const confirmPwInput = page.getByLabel(/^Confirmar nova senha$/i);

    // Rejects short password
    await newPwInput.fill('123');
    await confirmPwInput.fill('123');
    await saveBtn.click();
    await expect(page.getByRole('alert')).toHaveText(/A senha deve ter pelo menos 8 caracteres\./i);

    // Rejects mismatched passwords
    await newPwInput.fill('NovaSenhaSegura1');
    await confirmPwInput.fill('DiferenteSegura2');
    await saveBtn.click();
    await expect(page.getByRole('alert')).toHaveText(/As senhas informadas não coincidem\./i);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    // Cancel cleans URL hash and returns to login
    await cancelBtn.click();
    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();

    const currentUrl = new URL(page.url());
    expect(currentUrl.hash).toBe('');
    expect(currentUrl.search).toBe('');

    // Reload stays on login rather than re-entering recovery
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Definir nova senha' })).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('URL error spoofing resilience: shows allowlisted pt-BR message, never renders untrusted error_description, and cleans hash', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/#error=access_denied&error_description=LIGUE_0800_GOLPE');

    await expect(page.getByRole('heading', { name: 'Entrar no painel de TI' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText(
      /Link inválido ou já utilizado\. Solicite um novo link\./i
    );

    const bodyText = await page.locator('body').innerText();
    const bodyHtml = await page.locator('body').innerHTML();
    expect(bodyText).not.toContain('LIGUE_0800_GOLPE');
    expect(bodyHtml).not.toContain('LIGUE_0800_GOLPE');

    await expect.poll(() => new URL(page.url()).hash).toBe('');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
