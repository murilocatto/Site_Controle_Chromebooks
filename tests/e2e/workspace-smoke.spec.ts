import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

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
    fullPage: true,
  });
}

function getNav(page: Page, isMobile: boolean) {
  return page.getByRole('navigation', {
    name: isMobile ? 'Navegação inferior' : 'Navegação principal',
  });
}

test.describe('Anglo ChromeControl — Full Direct-Access E2E Smoke & Visual QA', () => {
  test('opens directly into Resumo without login and exercises every screen, flow, and modal', async ({
    page,
  }, testInfo) => {
    const project = testInfo.project.name;
    const isMobile = project === 'mobile';
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');

    // 1. Direct workspace load — zero login wall
    await expect(page.getByRole('heading', { name: 'Resumo' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Entrar no painel de TI/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sair$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Minha Conta/i })).toHaveCount(0);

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

    // 3. Reservas — deliver available reserve chromebook 011
    await nav.getByRole('button', { name: /Reservas/i }).click();
    await expect(page.getByRole('heading', { name: 'Reservas' })).toBeVisible();

    await page.getByRole('button', { name: /Novo empréstimo/i }).click();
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

    // 6. Backup & Privacidade LGPD modals
    await page.getByRole('button', { name: /Backup e dados/i }).click();
    const backupDialog = page.getByRole('dialog', { name: /Backup e dados/i });
    await expect(backupDialog).toBeVisible();
    await saveShot(page, project, '09-backup-modal.png');

    await backupDialog.getByRole('button', { name: /Aviso de privacidade/i }).click();
    const privacyDialog = page.getByRole('dialog', { name: /Privacidade e Proteção de Dados/i });
    await expect(privacyDialog).toBeVisible();
    await saveShot(page, project, '10-privacidade-lgpd.png');
    await privacyDialog.getByRole('button', { name: 'Entendi' }).click();
    await expect(privacyDialog).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(backupDialog).toHaveCount(0);

    // Return to Resumo
    await nav.getByRole('button', { name: /Resumo/i }).click();
    await expect(page.getByRole('heading', { name: 'Resumo' })).toBeVisible();

    // 7. Test Mapa Vivo do Carrinho slot click + Balcão Rápido lookup on Resumo
    const slot010 = page.getByRole('button', { name: /^010\b/i }).first();
    await slot010.click();
    await expect(page.getByText('Chromebook 010', { exact: true })).toBeVisible();
    await saveShot(page, project, '10b-dashboard-bay-dock.png');
    await slot010.click();

    const quickInput = page.getByLabel(/Consulta rápida por código/i);
    await quickInput.fill('010');
    await expect(page.getByText('Chromebook 010', { exact: true })).toBeVisible();
    await quickInput.fill('');

    // 8. Test Dark Mode toggle + Command Palette (Ctrl+K) + capture Dark Mode screenshots
    if (isMobile) {
      await page.getByRole('button', { name: /Ativar tema escuro/i }).click();
    } else {
      await page.getByRole('button', { name: /^Escuro$/i }).click();
    }
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(true);
    await assertNoOverflow(page, 'dashboard-dark');
    await saveShot(page, project, '11-dashboard-dark.png');

    // Open Command Palette and search for Chromebook 001
    if (isMobile) {
      await page.getByRole('button', { name: /Abrir busca rápida/i }).click();
    } else {
      await page.getByRole('button', { name: /Abrir busca rápida e comandos/i }).click();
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

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
