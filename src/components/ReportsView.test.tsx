import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Assignment, Equipment } from '../types';
import * as reportsModule from '../utils/reports';
import { ReportsView } from './ReportsView';

const sampleEquipment: Equipment = {
  id: 'CB-001',
  code: '001',
  type: 'chromebook',
  status: 'fixed_in_use',
  model: 'Lenovo 100e',
  serialNumber: 'SN-001',
  wmac: 'AA:BB:CC:00:00:01',
  currentAssignmentId: 'asg-1',
  fixedOwnerAssignmentId: 'asg-1',
  linkedReserveEquipmentId: null,
  notes: '',
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-07T10:00:00.000Z',
};

const returnedEquipment: Equipment = {
  id: 'CB-002',
  code: '002',
  type: 'chromebook',
  status: 'available',
  model: 'Acer C733',
  serialNumber: 'SN-002',
  wmac: 'AA:BB:CC:00:00:02',
  currentAssignmentId: null,
  fixedOwnerAssignmentId: null,
  linkedReserveEquipmentId: null,
  notes: '',
  createdAt: '2026-12-07T10:00:00.000Z',
  updatedAt: '2026-12-08T10:00:00.000Z',
};

const sampleAssignment: Assignment = {
  id: 'asg-1',
  mode: 'fixed',
  equipmentId: 'CB-001',
  chargerId: 'CAR-001',
  borrowerName: 'Ana Clara',
  ra: '12345',
  classOrSector: '9º Ano A',
  profile: 'student',
  photoDataUrl: null,
  signatureDataUrl: null,
  signatureTimestamp: null,
  notes: '',
  reason: 'fixed_kit',
  linkedFixedEquipmentId: null,
  deliveredAt: '2026-12-07T10:00:00.000Z',
  returnedAt: null,
  active: true,
  deliveredBy: 'TI Anglo',
  deliveryContractAccepted: true,
  deliveryContractVersion: 'v2.0',
};

const returnedDamagedAssignment: Assignment = {
  id: 'asg-2',
  mode: 'fixed',
  equipmentId: 'CB-002',
  chargerId: 'CAR-002',
  borrowerName: 'Lucas Martins',
  ra: '67890',
  classOrSector: '8º Ano B',
  profile: 'student',
  photoDataUrl: null,
  signatureDataUrl: 'data:image/png;base64,AAA=',
  signatureTimestamp: '2026-12-07T11:00:00.000Z',
  notes: '',
  reason: 'fixed_kit',
  linkedFixedEquipmentId: null,
  deliveredAt: '2026-12-07T11:00:00.000Z',
  returnedAt: '2026-12-08T16:00:00.000Z',
  active: false,
  deliveredBy: 'TI Anglo',
  deliveryContractAccepted: true,
  deliveryContractVersion: 'v2.0',
  returnCondition: 'damaged',
  returnChargerReturned: true,
  returnBoxReturned: true,
  returnNotes: 'Risco na tampa.',
  returnContractAccepted: true,
  returnContractVersion: 'v2.0',
};

describe('ReportsView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('hides delete button when canDelete is false and on Devolvidos tab even when canDelete is true', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('button', { name: /excluir cadastro selecionado/i })
    ).not.toBeInTheDocument();

    rerender(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={true}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', { name: /excluir cadastro selecionado/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Devolvidos (1)' }));
    expect(
      screen.queryByRole('button', { name: /excluir cadastro selecionado/i })
    ).not.toBeInTheDocument();
  });

  it('displays role="alert" when an export fails and shows loading state while Excel is generating', async () => {
    const user = userEvent.setup();
    let rejectExcel!: (err: Error) => void;
    const pendingExcel = new Promise<void>((_, reject) => {
      rejectExcel = reject;
    });
    vi.spyOn(reportsModule, 'exportGeneralExcel').mockReturnValue(pendingExcel);

    render(
      <ReportsView
        equipments={[sampleEquipment]}
        assignments={[sampleAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const exportBtn = screen.getByRole('button', { name: 'Exportar Excel (.xlsx)' });
    await user.click(exportBtn);

    expect(screen.getByRole('button', { name: 'Gerando Excel...' })).toBeDisabled();

    rejectExcel(new Error('Falha de escrita'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível gerar o relatório: Falha de escrita');
    expect(screen.getByRole('button', { name: 'Exportar Excel (.xlsx)' })).toBeEnabled();
  });

  it('filters Contracts & Returns Hub and triggers coordination batch PDF, ZIP, and Excel exports', async () => {
    const user = userEvent.setup();
    const bundlePdfSpy = vi
      .spyOn(reportsModule, 'exportContractsBundlePdf')
      .mockResolvedValue(undefined);
    const bundleZipSpy = vi
      .spyOn(reportsModule, 'exportContractsBundleZip')
      .mockResolvedValue(undefined);
    const summaryExcelSpy = vi
      .spyOn(reportsModule, 'exportContractsSummaryExcel')
      .mockResolvedValue(undefined);

    render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    // Filter pill: Contratos Ativos
    await user.click(screen.getByRole('button', { name: 'Contratos Ativos' }));
    expect(screen.getByText(/1 registro\(s\) no filtro/i)).toBeInTheDocument();

    // Filter pill: Com Avaria / Pendência
    await user.click(screen.getByRole('button', { name: 'Com Avaria / Pendência' }));
    expect(
      screen.getByText(/1 registro\(s\) no filtro \(0 ativo\(s\) • 1 devolução\(ões\)\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Caixa original')).toBeInTheDocument();

    // Search by name inside contracts hub
    await user.click(screen.getByRole('button', { name: 'Todos' }));
    const searchInput = screen.getByLabelText('Buscar nos contratos');
    await user.type(searchInput, 'Lucas');
    expect(screen.getByText(/1 registro\(s\) no filtro/i)).toBeInTheDocument();

    // Bundle type selector + Batch buttons
    await user.selectOptions(screen.getByLabelText('Documentos do pacote em lote'), 'return');
    await user.click(screen.getByRole('button', { name: /Baixar PDF Único \(Coordenação\)/i }));
    expect(bundlePdfSpy).toHaveBeenCalledWith(
      [returnedDamagedAssignment],
      expect.objectContaining({ assignments: [sampleAssignment, returnedDamagedAssignment] }),
      expect.objectContaining({ bundleType: 'return' })
    );

    await user.click(screen.getByRole('button', { name: /Baixar ZIP \(PDFs Separados\)/i }));
    expect(bundleZipSpy).toHaveBeenCalledWith(
      [returnedDamagedAssignment],
      expect.any(Object),
      expect.objectContaining({ bundleType: 'return' })
    );

    await user.click(screen.getByRole('button', { name: /Planilha de Contratos \(\.xlsx\)/i }));
    expect(summaryExcelSpy).toHaveBeenCalledWith(
      [returnedDamagedAssignment],
      expect.any(Object)
    );
  });

  it('separates Ativos and Devolvidos in Individual Report search and exports selected person PDFs', async () => {
    const user = userEvent.setup();
    const indPdfSpy = vi
      .spyOn(reportsModule, 'exportIndividualPdf')
      .mockResolvedValue(undefined);
    const returnPdfSpy = vi
      .spyOn(reportsModule, 'exportFixedReturnContractPdf')
      .mockResolvedValue(undefined);

    render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const individualSection = screen
      .getByRole('heading', { name: 'Ficha Individual com Pesquisa por Nome' })
      .closest('section')!;

    // Starts on Ativos (1)
    expect(
      within(individualSection).getByRole('button', { name: 'Ativos (1)' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(individualSection).getByText('Mostrando 1 de 1')).toBeInTheDocument();

    // Search active person
    const searchBox = within(individualSection).getByLabelText(
      'Pesquisar por nome, RA, turma ou código'
    );
    await user.type(searchBox, 'Ana');
    await user.click(within(individualSection).getByRole('button', { name: /Ana Clara/i }));
    await user.click(
      within(individualSection).getByRole('button', { name: 'Gerar Ficha Individual (PDF)' })
    );
    expect(indPdfSpy).toHaveBeenCalledWith(expect.any(Object), sampleAssignment);

    // Switch to Devolvidos (1) -> clears search/selection separation
    await user.clear(searchBox);
    await user.click(within(individualSection).getByRole('button', { name: 'Devolvidos (1)' }));
    expect(
      within(individualSection).getByRole('button', {
        name: 'Gerar Ficha Individual (PDF)',
      })
    ).toBeDisabled();

    await user.click(within(individualSection).getByRole('button', { name: /Lucas Martins/i }));
    await user.click(
      within(individualSection).getByRole('button', { name: 'Termo de Devolução (PDF)' })
    );
    expect(returnPdfSpy).toHaveBeenCalledWith(returnedDamagedAssignment, expect.any(Object));
  });

  it('triggers general report with status filter and class report exports', async () => {
    const user = userEvent.setup();
    const generalPdfSpy = vi
      .spyOn(reportsModule, 'exportGeneralPdf')
      .mockResolvedValue(undefined);
    const byClassExcelSpy = vi
      .spyOn(reportsModule, 'exportByClassExcel')
      .mockResolvedValue(undefined);
    const byClassPdfSpy = vi
      .spyOn(reportsModule, 'exportByClassPdf')
      .mockResolvedValue(undefined);

    render(
      <ReportsView
        equipments={[sampleEquipment]}
        assignments={[sampleAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    await user.selectOptions(screen.getByLabelText('Filtrar por Status'), 'fixed_in_use');
    await user.click(screen.getByRole('button', { name: 'Exportar PDF' }));
    expect(generalPdfSpy).toHaveBeenCalledWith(expect.any(Object), 'fixed_in_use');

    await user.selectOptions(screen.getByLabelText('Filtrar Turma / Setor'), '9º Ano A');
    await user.click(screen.getByRole('button', { name: 'Exportar Excel (Abas por Turma)' }));
    expect(byClassExcelSpy).toHaveBeenCalledWith(expect.any(Object), '9º Ano A');

    await user.click(screen.getByRole('button', { name: 'Exportar PDF por Turma' }));
    expect(byClassPdfSpy).toHaveBeenCalledWith(expect.any(Object), '9º Ano A');
  });

  it('filters Central de Contratos by year (matching delivery or return year) and clears year filter', async () => {
    const user = userEvent.setup();
    const crossYearReturned: Assignment = {
      ...returnedDamagedAssignment,
      id: 'asg-2025-2026',
      borrowerName: 'Beatriz Alves',
      deliveredAt: '2025-02-15T12:00:00.000Z',
      returnedAt: '2026-03-20T12:00:00.000Z',
    };
    const oldYearOnlyReturned: Assignment = {
      ...returnedDamagedAssignment,
      id: 'asg-2024',
      borrowerName: 'Carlos Eduardo',
      deliveredAt: '2024-02-10T12:00:00.000Z',
      returnedAt: '2024-11-25T12:00:00.000Z',
    };

    render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, crossYearReturned, oldYearOnlyReturned]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
      />
    );

    const yearSelect = screen.getByLabelText('Ano') as HTMLSelectElement;
    expect(yearSelect.id).toBe('reports-contracts-year');
    expect(screen.getByText(/3 registro\(s\) no filtro/i)).toBeInTheDocument();

    await user.selectOptions(yearSelect, '2024');
    expect(screen.getByText(/1 registro\(s\) no filtro/i)).toBeInTheDocument();
    expect(screen.getByText('Carlos Eduardo')).toBeInTheDocument();
    expect(screen.queryByText('Beatriz Alves')).not.toBeInTheDocument();

    // Cross-year contract delivered in 2025 & returned in 2026 matches both 2025 and 2026
    await user.selectOptions(yearSelect, '2025');
    expect(screen.getByText(/1 registro\(s\) no filtro/i)).toBeInTheDocument();
    expect(screen.getByText('Beatriz Alves')).toBeInTheDocument();

    await user.selectOptions(yearSelect, '2026');
    expect(screen.getByText(/2 registro\(s\) no filtro/i)).toBeInTheDocument();
    expect(screen.getAllByText('Ana Clara').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Beatriz Alves')).toBeInTheDocument();
    expect(screen.queryByText('Carlos Eduardo')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(yearSelect.value).toBe('ALL');
    expect(screen.getByText(/3 registro\(s\) no filtro/i)).toBeInTheDocument();
  });

  it('enforces admin-only returned contract cleanup without affecting active contracts or operator view', async () => {
    const user = userEvent.setup();
    const onDeleteReturnedAssignments = vi.fn().mockResolvedValue({
      ok: true,
      deleted: 1,
    });

    const { rerender } = render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={false}
        onDeleteAssignmentPrompt={vi.fn()}
        onDeleteReturnedAssignments={onDeleteReturnedAssignments}
      />
    );

    // Operator (canDelete=false) sees zero returned-contract cleanup controls
    expect(
      screen.queryByRole('button', { name: /excluir devolvido/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /excluir devolvidos selecionados/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: /selecionar contrato devolvido/i })
    ).not.toBeInTheDocument();

    rerender(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returnedDamagedAssignment]}
        history={[]}
        canDelete={true}
        onDeleteAssignmentPrompt={vi.fn()}
        onDeleteReturnedAssignments={onDeleteReturnedAssignments}
      />
    );

    // Active contract card has NO checkbox and NO Excluir Devolvido button
    const activeArticle = screen
      .getByRole('heading', { name: 'Ana Clara' })
      .closest('article')!;
    expect(within(activeArticle).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      within(activeArticle).queryByRole('button', { name: /excluir devolvido/i })
    ).not.toBeInTheDocument();

    // Returned contract card shows checkbox + Excluir Devolvido
    const returnedArticle = screen
      .getByRole('heading', { name: 'Lucas Martins' })
      .closest('article')!;
    expect(
      within(returnedArticle).getByRole('checkbox', {
        name: 'Selecionar contrato devolvido de Lucas Martins',
      })
    ).toBeInTheDocument();
    expect(
      within(returnedArticle).getByRole('button', { name: 'Excluir Devolvido' })
    ).toBeInTheDocument();

    // Batch select & delete only returned IDs via accessible ConfirmDialog
    await user.click(
      screen.getByRole('button', { name: 'Selecionar devolvidos do filtro (1)' })
    );
    await user.click(
      screen.getByRole('button', { name: 'Excluir Devolvidos Selecionados (1)' })
    );

    const batchDialog = screen.getByRole('dialog', { name: /excluir contratos devolvidos/i });
    await user.click(
      within(batchDialog).getByRole('button', { name: 'Excluir 1 contrato(s)' })
    );

    expect(onDeleteReturnedAssignments).toHaveBeenCalledWith(['asg-2']);
    expect(await screen.findByRole('status')).toHaveTextContent(
      '1 contrato(s) devolvido(s) excluído(s).'
    );

    // Single returned card delete via accessible ConfirmDialog
    await user.click(
      within(returnedArticle).getByRole('button', { name: 'Excluir Devolvido' })
    );
    const singleDialog = screen.getByRole('dialog', { name: /excluir contrato devolvido/i });
    await user.click(
      within(singleDialog).getByRole('button', { name: 'Confirmar exclusão' })
    );
    expect(onDeleteReturnedAssignments).toHaveBeenLastCalledWith(['asg-2']);
  });

  it('drops hidden returned selection when switching filters and falls back to ALL when last filtered year item is deleted', async () => {
    const user = userEvent.setup();
    const onDeleteReturnedAssignments = vi.fn().mockResolvedValue({
      ok: true,
      deleted: 1,
    });

    const returned2024: Assignment = {
      ...returnedDamagedAssignment,
      id: 'asg-ret-2024',
      borrowerName: 'Carlos Eduardo',
      classOrSector: '7º Ano A',
      deliveredAt: '2024-03-01T12:00:00.000Z',
      returnedAt: '2024-11-20T12:00:00.000Z',
    };
    const returned2026: Assignment = {
      ...returnedDamagedAssignment,
      id: 'asg-ret-2026',
      borrowerName: 'Lucas Martins',
      classOrSector: '8º Ano B',
      deliveredAt: '2026-02-10T12:00:00.000Z',
      returnedAt: '2026-12-08T16:00:00.000Z',
    };

    const { rerender } = render(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returned2024, returned2026]}
        history={[]}
        canDelete={true}
        onDeleteAssignmentPrompt={vi.fn()}
        onDeleteReturnedAssignments={onDeleteReturnedAssignments}
      />
    );

    const yearSelect = screen.getByLabelText('Ano') as HTMLSelectElement;

    // Filter to 2024 and select its returned contract
    await user.selectOptions(yearSelect, '2024');
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Selecionar contrato devolvido de Carlos Eduardo',
      })
    );
    expect(
      screen.getByRole('button', { name: 'Excluir Devolvidos Selecionados (1)' })
    ).toBeEnabled();

    // Switch to 2026 -> hidden 2024 contract must NOT stay selected for deletion
    await user.selectOptions(yearSelect, '2026');
    expect(
      screen.getByRole('button', { name: 'Excluir Devolvidos Selecionados (0)' })
    ).toBeDisabled();

    // Switch back to 2024, delete the last 2024 item via ConfirmDialog, and rerender without it
    await user.selectOptions(yearSelect, '2024');
    await user.click(screen.getByRole('button', { name: 'Excluir Devolvido' }));
    const confirmModal = screen.getByRole('dialog', { name: /excluir contrato devolvido/i });
    await user.click(
      within(confirmModal).getByRole('button', { name: 'Confirmar exclusão' })
    );
    expect(onDeleteReturnedAssignments).toHaveBeenCalledWith(['asg-ret-2024']);

    rerender(
      <ReportsView
        equipments={[sampleEquipment, returnedEquipment]}
        assignments={[sampleAssignment, returned2026]}
        history={[]}
        canDelete={true}
        onDeleteAssignmentPrompt={vi.fn()}
        onDeleteReturnedAssignments={onDeleteReturnedAssignments}
      />
    );

    expect(yearSelect.value).toBe('ALL');
    expect(screen.getByText(/2 registro\(s\) no filtro/i)).toBeInTheDocument();
    expect(screen.getByText('Lucas Martins')).toBeInTheDocument();
  });
});
