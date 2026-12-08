import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Equipment } from '../types';
import { InventoryView } from './InventoryView';

const sampleEquipments: Equipment[] = [
  {
    id: 'CB-001',
    code: '001',
    type: 'chromebook',
    status: 'available',
    model: 'Lenovo 100e',
    serialNumber: '001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
  {
    id: 'CAR-001',
    code: '001',
    type: 'charger',
    status: 'available',
    model: 'USB-C 45W',
    serialNumber: '001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
  {
    id: 'CAR-NXH8YAL001',
    code: 'NXH8YAL001',
    type: 'charger',
    status: 'available',
    model: 'USB-C 45W',
    serialNumber: 'NXH8YAL001',
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: '',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
];

describe('InventoryView', () => {
  it('renders exact equipment codes without CB-/CAR- prefixes or 001-500 copy and keeps tab counts accurate', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={false}
        onOpenEquipment={vi.fn()}
        onBatchCreate={vi.fn(() => ({ created: 0, skipped: 0 }))}
        onCreateSingle={vi.fn(() => ({ ok: true }))}
        onDeleteEquipments={vi.fn()}
      />
    );

    const renderedText = container.textContent ?? '';
    expect(renderedText).not.toMatch(/001[–-]500|001 a 500|CB-001|CAR-001|004|099/);
    expect(screen.getByText('NXH8YAL001')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /excluir vários/i })).not.toBeInTheDocument();

    const chromebooksTab = screen.getByRole('button', { name: 'Chromebooks (1)' });
    await user.click(chromebooksTab);

    // Other tab counts must NOT collapse to 0
    expect(screen.getByRole('button', { name: 'Todos (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chromebooks (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Carregadores (2)' })).toBeInTheDocument();
  });

  it('rejects negative batch numbers and supports sequential batch ranges above 500', async () => {
    const user = userEvent.setup();
    const onBatchCreate = vi.fn(() => ({ created: 100, skipped: 0 }));

    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={true}
        onOpenEquipment={vi.fn()}
        onBatchCreate={onBatchCreate}
        onCreateSingle={vi.fn(() => ({ ok: true }))}
        onDeleteEquipments={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /excluir vários/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cadastrar em lote/i }));
    const startInput = screen.getByPlaceholderText('Início');
    const endInput = screen.getByPlaceholderText('Fim');

    await user.type(startInput, '-5');
    await user.type(endInput, '10');
    await user.click(screen.getByRole('button', { name: /gerar lote/i }));

    expect(onBatchCreate).not.toHaveBeenCalled();
    expect(screen.getByText(/inteiros positivos válidos/i)).toBeInTheDocument();

    await user.clear(startInput);
    await user.clear(endInput);
    await user.type(startInput, '501');
    await user.type(endInput, '600');
    await user.click(screen.getByRole('button', { name: /gerar lote/i }));

    expect(onBatchCreate).toHaveBeenCalledWith('charger', 501, 600, '');
  });

  it('allows creating a single equipment with an alphanumeric code', async () => {
    const user = userEvent.setup();
    const onCreateSingle = vi.fn(() => ({ ok: true }));

    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={false}
        onOpenEquipment={vi.fn()}
        onBatchCreate={vi.fn(() => ({ created: 0, skipped: 0 }))}
        onCreateSingle={onCreateSingle}
        onDeleteEquipments={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /novo equipamento/i }));
    await user.type(
      screen.getByPlaceholderText('Código ou leia o QR'),
      '5CD2410KLM'
    );
    await user.click(screen.getByRole('button', { name: /salvar equipamento/i }));

    expect(onCreateSingle).toHaveBeenCalledWith('chromebook', '5CD2410KLM', '', '', '');
  });

  it('shows WMAC input only for chromebooks and passes it when filled', async () => {
    const user = userEvent.setup();
    const onCreateSingle = vi.fn(() => ({ ok: true }));

    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={false}
        onOpenEquipment={vi.fn()}
        onBatchCreate={vi.fn(() => ({ created: 0, skipped: 0 }))}
        onCreateSingle={onCreateSingle}
        onDeleteEquipments={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /novo equipamento/i }));
    const wmacInput = screen.getByLabelText(/endereço mac \(wmac\)/i);
    expect(wmacInput).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^tipo$/i), 'charger');
    expect(screen.queryByLabelText(/endereço mac \(wmac\)/i)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^tipo$/i), 'chromebook');
    await user.type(screen.getByPlaceholderText('Código ou leia o QR'), '5CD2410KLM');
    await user.type(screen.getByLabelText(/endereço mac \(wmac\)/i), 'AA:BB:CC:DD:EE:FF');
    await user.click(screen.getByRole('button', { name: /salvar equipamento/i }));

    expect(onCreateSingle).toHaveBeenCalledWith(
      'chromebook',
      '5CD2410KLM',
      '',
      '',
      '',
      'AA:BB:CC:DD:EE:FF'
    );
  });

  it('imports equipments from uploaded .csv spreadsheet with preview and normalized WMAC', async () => {
    const user = userEvent.setup();
    const onImportEquipments = vi.fn().mockResolvedValue({
      ok: true,
      created: 1,
      skipped: 0,
    });

    render(
      <InventoryView
        equipments={sampleEquipments}
        assignments={[]}
        canDelete={false}
        onOpenEquipment={vi.fn()}
        onBatchCreate={vi.fn(() => ({ created: 0, skipped: 0 }))}
        onCreateSingle={vi.fn(() => ({ ok: true }))}
        onImportEquipments={onImportEquipments}
        onDeleteEquipments={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /importar planilha/i }));
    expect(
      screen.getByRole('dialog', { name: /importar equipamentos/i })
    ).toBeInTheDocument();

    const csvContent = [
      'Tipo;Codigo;Modelo;WMAC;Observacoes',
      'Chromebook;nxh8yal010;Acer C733;aa:bb:cc:11:22:33;Sala 2',
    ].join('\n');
    const file = new File([csvContent], 'equipamentos.csv', { type: 'text/csv' });

    const fileInput = screen.getByLabelText(/arquivo da planilha/i);
    await user.upload(fileInput, file);

    expect(
      await screen.findByText(/1 equipamento\(s\) válido\(s\) pronto\(s\) para importar/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/NXH8YAL010/)).toBeInTheDocument();
    expect(screen.getByText(/AA:BB:CC:11:22:33/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirmar importação \(1\)/i }));

    expect(onImportEquipments).toHaveBeenCalledWith([
      {
        type: 'chromebook',
        code: 'NXH8YAL010',
        model: 'Acer C733',
        wmac: 'AA:BB:CC:11:22:33',
        notes: 'Sala 2',
      },
    ]);
    expect(await screen.findByRole('status')).toHaveTextContent(
      '1 equipamento(s) criado(s), 0 já existente(s) ignorado(s).'
    );
  });
});
