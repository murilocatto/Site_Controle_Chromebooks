import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createWorkspaceFixture } from './workspace-fixture';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'qa-screenshots');

async function assertNoOverflow(page: Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(hasOverflow, `Horizontal overflow detected on ${label}`).toBe(false);
}

async function saveShot(page: Page, projectName: string, filename: string) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${projectName}-${filename}`),
    fullPage: !filename.includes('dashboard'),
  });
}

function getNav(page: Page, isMobile: boolean) {
  return page.getByRole('navigation', {
    name: isMobile ? 'Navegação inferior' : 'Navegação principal',
  });
}

test.describe('Balcão com API compartilhada', () => {
  test('mostra a falha da API e recupera os dados ao tentar de novo', async ({ page }) => {
    const workspace = createWorkspaceFixture();
    await workspace.install(page.context());
    let databaseAvailable = false;
    await page.route('**/api/workspace', async (route) => {
      if (databaseAvailable) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 503,
        json: { ok: false, error: 'Banco temporariamente indisponível.' },
      });
    });

    await page.goto('/');
    await expect(page.getByText('Banco temporariamente indisponível.')).toBeVisible();
    databaseAvailable = true;
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByText('Banco temporariamente indisponível.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Devolver', exact: true }).click();
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /Estudante de Teste/i })
    ).toBeVisible();
    expect(workspace.unhandled).toEqual([]);
  });

  test('registra empréstimos e devoluções visíveis em outro navegador', async ({
    page,
    browser,
    contextOptions,
  }, testInfo) => {
    const project = testInfo.project.name;
    const isMobile = project === 'mobile';
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const workspace = createWorkspaceFixture();
    await workspace.install(page.context());
    await page.goto('/');

    // 1. Direct workspace load — zero login wall
    await expect(page.getByRole('heading', { name: 'Balcão', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Entrar no painel de TI/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sair$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Minha Conta/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Backup e dados/i })).toHaveCount(0);

    for (const action of ['Emprestar', 'Devolver']) {
      await expect(page.getByRole('button', { name: action, exact: true })).toBeInViewport();
    }
    await assertNoOverflow(page, 'dashboard');
    await saveShot(page, project, '01-dashboard.png');

    // Verify nav buttons meet >= 44px touch targets
    const nav = getNav(page, isMobile);
    const navButtons = nav.getByRole('button');
    const navCount = await navButtons.count();
    expect(navCount).toBe(5);
    for (let i = 0; i < navCount; i++) {
      const box = await navButtons.nth(i).boundingBox();
      expect(box).not.toBeNull();
      if (box) expect(box.height).toBeGreaterThanOrEqual(44);
    }

    // 2. Kits fixos — test conflict detection, contract guard, and deliver Kit Fixo 010
    await nav.getByRole('button', { name: isMobile ? /^Fixos$/i : /Kits fixos/i }).click();
    await expect(page.getByRole('heading', { name: 'Kits fixos' })).toBeVisible();

    await page.getByRole('button', { name: /Nova entrega/i }).click();
    await expect(page.getByRole('heading', { name: 'Entregar kit fixo' })).toBeVisible();

    await page.getByLabel(/^Código do Chromebook/i).fill('001');
    await expect(page.getByText(/Alerta: Chromebook 001 já está/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Registrar entrega/i })).toBeDisabled();

    await page.getByLabel(/^Código do Chromebook/i).fill('010');
    await page.getByLabel(/^Carregador/i).fill('010');
    await page.getByLabel(/Nome da pessoa/i).fill('Ana Clara Silva');
    await page.getByLabel(/Perfil/i).selectOption('student');
    await page.getByLabel(/^RA$/i).fill('2026001');
    await page.getByLabel(/Turma ou setor/i).fill('9º Ano A');

    await page.getByRole('button', { name: /Ver texto completo das cláusulas/i }).click();
    await expect(page.getByText('1. OBJETO')).toBeVisible();
    await page.getByRole('button', { name: /Registrar entrega/i }).click();
    await expect(page.getByRole('alert')).toContainText(/Confirme a ciência do Termo de Entrega/i);

    await page.getByLabel(/Li e concordo com o Termo de Comodato/i).check();
    await assertNoOverflow(page, 'kits-fixos-form');
    await saveShot(page, project, '02-kits-fixos-form.png');

    await page.getByRole('button', { name: /Registrar entrega/i }).click();
    await expect(
      page.getByRole('status').filter({ hasText: /Kit Fixo 010 entregue para Ana Clara Silva/i })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ana Clara Silva' })).toBeVisible();
    await assertNoOverflow(page, 'kits-fixos-list');
    await saveShot(page, project, '03-kits-fixos-active.png');

    // Open Termo de Devolução modal for Ana Clara Silva and complete return
    await page.getByLabel(/Buscar nome, RA, turma ou código/i).fill('Ana Clara Silva');
    await page.getByRole('button', { name: /^Devolver$/i }).first().click();
    const returnDialog = page.getByRole('dialog');
    await expect(returnDialog).toBeVisible();
    await saveShot(page, project, '04-return-contract-modal.png');

    await returnDialog.getByLabel(/Confirmo o Termo de Devolução/i).check();
    await returnDialog.getByRole('button', { name: /Confirmar Devolução e Salvar Termo/i }).click();
    await expect(returnDialog.getByText(/Devolução e Termo registrados com sucesso/i)).toBeVisible();
    await returnDialog.getByRole('button', { name: /Concluir e Fechar/i }).click();

    // Empréstimo iniciado no Resumo do primeiro navegador.
    await nav.getByRole('button', { name: /^Resumo$/i }).click();
    await page.getByRole('button', { name: 'Emprestar', exact: true }).click();
    await page.getByLabel(/^Código do Chromebook/i).fill('011');
    await page.getByLabel(/Nome da pessoa/i).fill('Pedro Henrique');
    await page.getByLabel(/Turma ou setor/i).fill('7º Ano B');
    await page.getByRole('button', { name: /Registrar empréstimo/i }).click();

    await expect(
      page.getByRole('status').filter({ hasText: /Reserva 011 entregue para Pedro Henrique/i })
    ).toBeVisible();
    await assertNoOverflow(page, 'diario-reserva');
    await saveShot(page, project, '05-reservas.png');

    // 4. Inventário — create single alphanumeric equipment with WMAC, open detail modal
    await nav.getByRole('button', { name: /Inventário/i }).click();
    await expect(page.getByRole('heading', { name: 'Inventário' })).toBeVisible();
    await saveShot(page, project, '06-inventario.png');

    await page.getByRole('button', { name: /Novo equipamento/i }).click();
    const createDialog = page.getByRole('dialog', { name: /Cadastrar equipamento/i });
    await expect(createDialog).toBeVisible();
    await createDialog.getByPlaceholder('Código ou leia o QR').fill('NXH8YAL099');
    await createDialog.getByLabel(/Modelo/i).fill('Acer Chromebook 311');
    await createDialog.getByLabel(/Endereço MAC \(WMAC\)/i).fill('aa:bb:cc:11:22:33');
    await createDialog.getByRole('button', { name: /Salvar equipamento/i }).click();

    await expect(createDialog).toHaveCount(0);
    await page.getByLabel(/Buscar por código, aluno ou RA/i).fill('NXH8YAL099');
    await expect(page.getByText('NXH8YAL099')).toBeVisible();
    await assertNoOverflow(page, 'inventario-filtered');

    // Open Ficha Detalhada modal
    await page.getByRole('button', { name: /^NXH8YAL099/i }).click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog).toContainText('AA:BB:CC:11:22:33');
    await saveShot(page, project, '07-ficha-equipamento.png');

    await page.keyboard.press('Escape');
    await expect(detailDialog).toHaveCount(0);

    // 5. Relatórios
    await nav.getByRole('button', { name: /Relatórios/i }).click();
    await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
    await expect(page.getByText('Ana Clara Silva').first()).toBeVisible();
    await assertNoOverflow(page, 'relatorios');
    await saveShot(page, project, '08-relatorios.png');

    // Outro contexto de navegação, sem acesso ao armazenamento do primeiro.
    const secondContext = await browser.newContext({
      ...contextOptions,
      viewport: page.viewportSize(),
      isMobile,
      hasTouch: isMobile,
      serviceWorkers: 'block',
    });
    try {
      await workspace.install(secondContext);
      const secondPage = await secondContext.newPage();
      secondPage.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      secondPage.on('pageerror', (error) => pageErrors.push(error.message));
      await secondPage.goto(page.url());
      await expect(secondPage.getByRole('heading', { name: 'Balcão', exact: true })).toBeVisible();
      await secondPage.getByRole('button', { name: 'Devolver', exact: true }).click();
      const picker = secondPage.getByRole('dialog', { name: 'Devolver Chromebook' });
      await picker.getByRole('textbox', { name: 'Buscar empréstimo' }).fill('Pedro Henrique');
      const loan = picker.getByRole('button', { name: /Pedro Henrique/i });
      await expect(loan).toContainText('011');
      await assertNoOverflow(secondPage, 'devolver');
      await saveShot(secondPage, project, '09-devolver.png');
      await loan.click();
      await picker.getByRole('button', { name: 'Confirmar devolução' }).click();
      await expect(
        secondPage.getByRole('status').filter({ hasText: /Devolução registrada/i })
      ).toBeVisible();
    } finally {
      await secondContext.close();
    }

    // O primeiro navegador recarrega o inventário pelo servidor.
    await page.reload();
    await nav.getByRole('button', { name: /Reservas/i }).click();
    await page.getByLabel(/Buscar nome, RA, turma ou código/i).fill('Pedro Henrique');
    await expect(page.getByRole('heading', { name: 'Pedro Henrique' })).toHaveCount(0);
    await nav.getByRole('button', { name: /Inventário/i }).click();
    await page.getByRole('button', { name: /^Chromebooks /i }).click();
    await page.getByLabel(/Buscar por código, aluno ou RA/i).fill('011');
    await expect(page.getByRole('button', { name: /^011\b.*Disponível/i })).toBeVisible();
    await nav.getByRole('button', { name: /^Resumo$/i }).click();

    // 8. Test Dark Mode toggle + Command Palette (Ctrl+K) + capture Dark Mode screenshots
    if (isMobile) {
      await page.getByRole('button', { name: /Ativar tema escuro/i }).click();
    } else {
      await page.getByRole('button', { name: /^Escuro$/i }).click();
    }
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Balcão', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await assertNoOverflow(page, 'dashboard-dark');
    await saveShot(page, project, '11-dashboard-dark.png');

    // Open Command Palette and search for Chromebook 001
    if (isMobile) {
      await page.getByRole('button', { name: /Abrir busca rápida/i }).click();
    } else {
      await page.keyboard.press('Control+k');
    }
    const paletteDialog = page.getByRole('dialog', { name: /Busca rápida e comandos/i });
    await expect(paletteDialog).toBeVisible();
    await paletteDialog.getByLabel(/Buscar equipamento, pessoa ou ação/i).fill('001');
    await expect(paletteDialog.getByText(/Chromebook 001/i).first()).toBeVisible();
    await saveShot(page, project, '12-command-palette-dark.png');
    await page.keyboard.press('Escape');
    await expect(paletteDialog).toHaveCount(0);

    // Dark Mode Inventário screenshot
    await nav.getByRole('button', { name: /Inventário/i }).click();
    await expect(page.getByRole('heading', { name: 'Inventário' })).toBeVisible();
    await assertNoOverflow(page, 'inventario-dark');
    await saveShot(page, project, '13-inventario-dark.png');

    // Dark Mode Relatórios screenshot
    await nav.getByRole('button', { name: /Relatórios/i }).click();
    await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
    await assertNoOverflow(page, 'relatorios-dark');
    await saveShot(page, project, '14-relatorios-dark.png');

    expect(workspace.unhandled).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
