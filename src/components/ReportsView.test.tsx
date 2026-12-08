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
});
