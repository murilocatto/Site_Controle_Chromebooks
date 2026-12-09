import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  BatteryCharging,
  CheckCircle2,
  Download,
  Laptop,
  Layers,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Assignment, AssignmentMode, Equipment, EquipmentType } from '../types';
import { buildInventoryViewData } from '../features/inventory/inventoryDomain';
import { Modal } from '../shared/components/Modal';
import {
  MAX_EQUIPMENT_CODE_LENGTH,
  parseStrictTagNumber,
} from '../shared/schemas/inventory';
import {
  compareEquipmentCodes,
  extractEquipmentCode,
  getIncompleteTags,
  getStatusBadgeClasses,
  getStatusLabel,
  parseScannedCode,
} from '../utils/formatters';
import {
  exportEquipmentImportTemplateExcel,
  parseEquipmentImportFile,
  type EquipmentImportParseResult,
  type EquipmentImportRow,
} from '../utils/spreadsheetImport';
import { IncompleteTags } from './IncompleteTags';
import { QrScannerModal } from './QrScannerModal';

interface InventoryViewProps {
  equipments: Equipment[];
  assignments: Assignment[];
  initialFilter?: string;
  initialSearch?: string;
  onOpenEquipment: (eq: Equipment) => void;
  onQuickDeliver?: (mode: AssignmentMode, code: string) => void;
  onQuickReturn?: (equipmentId: string, restoreFixed: boolean) => Promise<void> | void;
  onQuickFinishMaintenance?: (
    equipmentId: string,
    returnToFixedOwner: boolean
  ) => Promise<boolean>;
  onBatchCreate: (
    type: EquipmentType,
    startNum: number,
    endNum: number,
    model: string
  ) =>
    | { created: number; skipped: number; error?: string }
    | Promise<{ created: number; skipped: number; error?: string }>;
  onCreateSingle: (
    type: EquipmentType,
    code: string,
    model: string,
    serialNumber: string,
    notes: string,
    wmac?: string
  ) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
  onImportEquipments?: (
    items: EquipmentImportRow[]
  ) => Promise<{ ok: boolean; created: number; skipped: number; error?: string }>;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  equipments,
  assignments,
  initialFilter = 'all',
  initialSearch = '',
  onOpenEquipment,
  onQuickDeliver,
  onQuickReturn,
  onQuickFinishMaintenance,
  onBatchCreate,
  onCreateSingle,
  onImportEquipments,
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | EquipmentType>('all');
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter);
  const [search, setSearch] = useState(initialSearch);
  const [sortBy, setSortBy] = useState<'code' | 'status' | 'borrower'>('code');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchType, setBatchType] = useState<EquipmentType>('charger');
  const [batchStart, setBatchStart] = useState('');
  const [batchEnd, setBatchEnd] = useState('');
  const [batchModel, setBatchModel] = useState('');
  const [batchMsg, setBatchMsg] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const [singleOpen, setSingleOpen] = useState(false);
  const [singleSaving, setSingleSaving] = useState(false);
  const [singleType, setSingleType] = useState<EquipmentType>('chromebook');
  const [singleCode, setSingleCode] = useState('');
  const [singleModel, setSingleModel] = useState('');
  const [singleSerial, setSingleSerial] = useState('');
  const [singleWmac, setSingleWmac] = useState('');
  const [singleNotes, setSingleNotes] = useState('');
  const [singleErr, setSingleErr] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importDefaultType, setImportDefaultType] = useState<EquipmentType>('chromebook');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importParseResult, setImportParseResult] =
    useState<EquipmentImportParseResult | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [importStatus, setImportStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);

  const closeBatchModal = () => setBatchOpen(false);
  const closeSingleModal = () => {
    setSingleOpen(false);
    setSingleWmac('');
  };
  const closeImportModal = () => {
    setImportOpen(false);
    setImportFile(null);
    setImportParseResult(null);
    setImportStatus(null);
  };

  const { assignmentById, filteredList: rawFilteredList, counts } = useMemo(
    () =>
      buildInventoryViewData({
        equipments,
        assignments,
        typeFilter,
        statusFilter,
        search,
      }),
    [equipments, assignments, typeFilter, statusFilter, search]
  );

  const filteredList = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...rawFilteredList].sort((a, b) => {
      if (sortBy === 'code') {
        if (a.type !== b.type) return a.type === 'chromebook' ? -1 : 1;
        return compareEquipmentCodes(a.code, b.code) * dir;
      }
      if (sortBy === 'status') {
        const cmp = getStatusLabel(a.status).localeCompare(getStatusLabel(b.status), 'pt-BR');
        return cmp !== 0 ? cmp * dir : compareEquipmentCodes(a.code, b.code);
      }
      const asgA = a.currentAssignmentId ?? a.fixedOwnerAssignmentId;
      const asgB = b.currentAssignmentId ?? b.fixedOwnerAssignmentId;
      const nameA = (asgA ? assignmentById.get(asgA)?.borrowerName : '') ?? '';
      const nameB = (asgB ? assignmentById.get(asgB)?.borrowerName : '') ?? '';
      if (!nameA && !nameB) return compareEquipmentCodes(a.code, b.code);
      if (!nameA) return 1;
      if (!nameB) return -1;
      return nameA.localeCompare(nameB, 'pt-BR') * dir;
    });
  }, [rawFilteredList, sortBy, sortDir, assignmentById]);

  const handleToggleSort = (column: 'code' | 'status' | 'borrower') => {
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir('asc');
    }
  };

  const handleRowQuickAction = async (id: string, fn: () => Promise<void | boolean> | void) => {
    if (busyRowId) return;
    setBusyRowId(id);
    try {
      await fn();
    } finally {
      setBusyRowId(null);
    }
  };

  const hasActiveFilters = typeFilter !== 'all' || statusFilter !== 'all' || search.trim() !== '';

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchSaving) return;
    const s = parseStrictTagNumber(batchStart);
    const end = parseStrictTagNumber(batchEnd);
    if (s === null || end === null) {
      setBatchMsg({
        type: 'error',
        text: 'Informe códigos inteiros positivos válidos.',
      });
      return;
    }
    setBatchSaving(true);
    try {
      const res = await onBatchCreate(batchType, s, end, batchModel);
      if (res.error) {
        setBatchMsg({ type: 'error', text: res.error });
        return;
      }
      setBatchMsg({
        type: 'success',
        text: `${res.created} item(ns) criado(s) e ${res.skipped} já existente(s) ignorado(s).`,
      });
    } finally {
      setBatchSaving(false);
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (singleSaving) return;
    setSingleSaving(true);
    try {
      setSingleErr(null);
      const cleanWmac = singleType === 'chromebook' ? singleWmac.trim() : '';
      const res = cleanWmac
        ? await onCreateSingle(
            singleType,
            singleCode,
            singleModel,
            singleSerial,
            singleNotes,
            cleanWmac
          )
        : await onCreateSingle(
            singleType,
            singleCode,
            singleModel,
            singleSerial,
            singleNotes
          );
      if (!res.ok) {
        setSingleErr(res.error ?? 'Não foi possível cadastrar.');
        return;
      }
      setSingleCode('');
      setSingleModel('');
      setSingleSerial('');
      setSingleWmac('');
      setSingleNotes('');
      closeSingleModal();
    } finally {
      setSingleSaving(false);
    }
  };

  const handleDownloadImportTemplate = async () => {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      await exportEquipmentImportTemplateExcel();
    } catch {
      setImportStatus({
        type: 'error',
        text: 'Não foi possível gerar a planilha modelo (.xlsx).',
      });
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setImportStatus(null);
    setImportFile(file);
    if (!file) {
      setImportParseResult(null);
      return;
    }
    setImportParsing(true);
    try {
      const parsed = await parseEquipmentImportFile(file, importDefaultType);
      setImportParseResult(parsed);
    } finally {
      setImportParsing(false);
    }
  };

  const handleImportDefaultTypeChange = async (
    e: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const nextType = e.target.value as EquipmentType;
    setImportDefaultType(nextType);
    if (!importFile) return;
    setImportParsing(true);
    try {
      const parsed = await parseEquipmentImportFile(importFile, nextType);
      setImportParseResult(parsed);
    } finally {
      setImportParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (
      !onImportEquipments ||
      !importParseResult ||
      importParseResult.items.length === 0 ||
      importing
    ) {
      return;
    }
    setImporting(true);
    setImportStatus(null);
    try {
      const res = await onImportEquipments(importParseResult.items);
      if (!res.ok) {
        setImportStatus({
          type: 'error',
          text: res.error ?? 'Não foi possível importar os equipamentos.',
        });
        return;
      }
      setImportStatus({
        type: 'success',
        text: `${res.created} equipamento(s) criado(s), ${res.skipped} já existente(s) ignorado(s).`,
      });
      setImportParseResult(null);
      setImportFile(null);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho direto */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">
            Inventário
          </h1>
          <p className="mt-0.5 text-sm tabular-nums text-ink-2">
            {counts.chromebook} Chromebooks e {counts.charger} carregadores
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setImportFile(null);
              setImportParseResult(null);
              setImportStatus(null);
              setImportDefaultType('chromebook');
              setImportOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-ink/5"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar planilha
          </button>

          <button
            type="button"
            onClick={() => {
              setBatchMsg(null);
              setBatchOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-ink/5"
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            Cadastrar em lote
          </button>

          <button
            type="button"
            onClick={() => {
              setSingleErr(null);
              setSingleWmac('');
              setSingleOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-inverse px-4 text-xs font-medium text-on-inverse transition-colors duration-150 hover:bg-inverse/80 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo equipamento
          </button>
        </div>
      </div>

      {/* Barra de filtros inline */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          className="inline-flex rounded-lg border border-line bg-sunken p-0.5"
          role="group"
          aria-label="Filtrar por tipo de equipamento"
        >
          {(
            [
              ['all', `Todos (${counts.all})`],
              ['chromebook', `Chromebooks (${counts.chromebook})`],
              ['charger', `Carregadores (${counts.charger})`],
            ] as Array<['all' | EquipmentType, string]>
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              aria-pressed={typeFilter === val}
              onClick={() => setTypeFilter(val)}
              className={`min-h-11 rounded-md px-3 text-xs font-medium tabular-nums transition-colors duration-150 ${
                typeFilter === val
                  ? 'bg-surface text-ink'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            id="inventory-status-filter"
            name="statusFilter"
            aria-label="Filtrar por status do equipamento"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
          >
            <option value="all">Todos os status</option>
            <option value="available">Disponível</option>
            <option value="fixed_in_use">Fixo em uso</option>
            <option value="reserve_in_use">Reserva em uso</option>
            <option value="maintenance">Em manutenção</option>
            <option value="incomplete">Cadastros pendentes</option>
          </select>

          <div className="relative min-w-[200px] flex-1 sm:w-60 sm:flex-none">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
              aria-hidden="true"
            />
            <input
              id="inventory-search"
              name="inventorySearch"
              type="text"
              aria-label="Buscar por código, aluno ou RA"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar código, nome, RA…"
              className="min-h-11 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-8 text-xs text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca do inventário"
                className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-ink-3 hover:bg-ink/5 hover:text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabela / Lista limpa */}
      {filteredList.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface py-10 text-center text-sm text-ink-2">
          <p>Nenhum equipamento encontrado.</p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setStatusFilter('all');
                setSearch('');
              }}
              className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink hover:bg-ink/5"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="hidden grid-cols-12 gap-3 border-b border-line bg-sunken px-4 py-2.5 text-xs font-medium text-ink-2 sm:grid">
            <button
              type="button"
              onClick={() => handleToggleSort('code')}
              className="col-span-3 inline-flex items-center gap-1 text-left hover:text-ink"
            >
              Código
              <ArrowUpDown
                className={`h-3 w-3 ${sortBy === 'code' ? 'text-ink' : 'opacity-50'}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={() => handleToggleSort('status')}
              className="col-span-2 inline-flex items-center gap-1 text-left hover:text-ink"
            >
              Status
              <ArrowUpDown
                className={`h-3 w-3 ${sortBy === 'status' ? 'text-ink' : 'opacity-50'}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={() => handleToggleSort('borrower')}
              className="col-span-4 inline-flex items-center gap-1 text-left hover:text-ink"
            >
              Responsável
              <ArrowUpDown
                className={`h-3 w-3 ${sortBy === 'borrower' ? 'text-ink' : 'opacity-50'}`}
                aria-hidden="true"
              />
            </button>
            <span className="col-span-3 text-right">Ações</span>
          </div>

          <div className="divide-y divide-line">
            {filteredList.map((eq) => {
              const asgId = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
              const asg = asgId ? assignmentById.get(asgId) : undefined;
              const tags = getIncompleteTags(asg);

              return (
                <div
                  key={eq.id}
                  className="flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-ink/5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenEquipment(eq)}
                    className="grid min-h-11 min-w-0 flex-1 grid-cols-1 items-center gap-1.5 text-left sm:grid-cols-9 sm:gap-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5 sm:col-span-3">
                      <span className="shrink-0 text-ink-3">
                        {eq.type === 'chromebook' ? (
                          <Laptop className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <BatteryCharging className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <span className="block truncate font-mono text-sm font-semibold text-ink">
                          {eq.code}
                        </span>
                        <span className="block truncate text-xs text-ink-2">
                          {eq.model}
                        </span>
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClasses(
                          eq.status
                        )}`}
                      >
                        {getStatusLabel(eq.status)}
                      </span>
                    </div>

                    <div className="min-w-0 sm:col-span-4">
                      {asg ? (
                        <div className="space-y-0.5">
                          <p className="truncate text-sm font-medium text-ink">
                            {asg.borrowerName}
                          </p>
                          <p className="truncate text-xs text-ink-2">
                            {asg.classOrSector || 'Sem turma'}
                            {asg.ra ? `, RA ${asg.ra}` : ''}
                            {eq.linkedReserveEquipmentId
                              ? ` — reserva ${extractEquipmentCode(eq.linkedReserveEquipmentId)}`
                              : ''}
                            {asg.linkedFixedEquipmentId
                              ? ` — fixo ${extractEquipmentCode(asg.linkedFixedEquipmentId)}`
                              : ''}
                          </p>
                          {tags.length > 0 && <IncompleteTags tags={tags} />}
                        </div>
                      ) : (
                        <span className="text-xs text-ink-3">—</span>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    {eq.type === 'chromebook' &&
                      eq.status === 'available' &&
                      onQuickDeliver && (
                        <button
                          type="button"
                          onClick={() => onQuickDeliver('reserve', eq.code)}
                          title={`Emprestar Chromebook ${eq.code}`}
                          className="hidden min-h-11 items-center rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:bg-ink/5 md:inline-flex"
                        >
                          Emprestar
                        </button>
                      )}
                    {eq.type === 'chromebook' &&
                      eq.status === 'reserve_in_use' &&
                      onQuickReturn && (
                        <button
                          type="button"
                          disabled={busyRowId === eq.id}
                          onClick={() =>
                            void handleRowQuickAction(eq.id, () =>
                              onQuickReturn(eq.id, Boolean(asg?.linkedFixedEquipmentId))
                            )
                          }
                          className="hidden min-h-11 items-center gap-1 rounded-lg border border-line bg-sunken px-2.5 text-xs font-medium text-ink transition-colors hover:bg-ink/5 disabled:opacity-50 md:inline-flex"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          Devolver
                        </button>
                      )}
                    {eq.status === 'maintenance' && onQuickFinishMaintenance && (
                      <button
                        type="button"
                        disabled={busyRowId === eq.id}
                        onClick={() =>
                          void handleRowQuickAction(eq.id, () =>
                            onQuickFinishMaintenance(eq.id, true)
                          )
                        }
                        className="hidden min-h-11 items-center gap-1 rounded-lg border border-line bg-sunken px-2.5 text-xs font-medium text-ink transition-colors hover:bg-ink/5 disabled:opacity-50 md:inline-flex"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Liberar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Cadastro em Lote */}
      <Modal
        open={batchOpen}
        onClose={closeBatchModal}
        disableClose={batchSaving}
        title="Cadastro em lote"
        titleId="batch-create-modal-title"
        closeLabel="Fechar cadastro em lote"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleBatchSubmit} noValidate aria-busy={batchSaving}>
          <fieldset disabled={batchSaving} className="space-y-4">
            <div>
              <label
                htmlFor="batch-type"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Tipo
              </label>
              <select
                id="batch-type"
                value={batchType}
                onChange={(e) => setBatchType(e.target.value as EquipmentType)}
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              >
                <option value="charger">Carregadores</option>
                <option value="chromebook">Chromebooks</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="batch-start"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Código inicial
                </label>
                <input
                  id="batch-start"
                  type="number"
                  min={1}
                  required
                  value={batchStart}
                  onChange={(e) => setBatchStart(e.target.value)}
                  placeholder="Início"
                  className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
                />
              </div>
              <div>
                <label
                  htmlFor="batch-end"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Código final
                </label>
                <input
                  id="batch-end"
                  type="number"
                  min={1}
                  required
                  value={batchEnd}
                  onChange={(e) => setBatchEnd(e.target.value)}
                  placeholder="Fim"
                  className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="batch-model"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Modelo padrão (opcional)
              </label>
              <input
                id="batch-model"
                type="text"
                value={batchModel}
                onChange={(e) => setBatchModel(e.target.value)}
                placeholder={
                  batchType === 'charger' ? 'Carregador USB-C 45W' : 'Samsung Chromebook 4'
                }
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              />
            </div>

            {batchMsg && (
              <div
                role={batchMsg.type === 'error' ? 'alert' : 'status'}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  batchMsg.type === 'error'
                    ? 'border-signal/40 bg-signal/5 text-signal'
                    : 'border-line bg-sunken text-ink'
                }`}
              >
                {batchMsg.text}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeBatchModal}
                className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-surface px-4 text-xs font-medium text-ink-2 hover:bg-ink/5"
              >
                Fechar
              </button>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-lg bg-inverse px-4 text-xs font-medium text-on-inverse hover:bg-inverse/80"
              >
                {batchSaving ? 'Salvando…' : 'Gerar lote'}
              </button>
            </div>
          </fieldset>
        </form>
      </Modal>

      {/* Modal Cadastro Unitário */}
      <Modal
        open={singleOpen}
        onClose={closeSingleModal}
        disableClose={singleSaving}
        title="Cadastrar equipamento"
        titleId="single-create-modal-title"
        closeLabel="Fechar cadastro de equipamento"
        maxWidthClass="max-w-md"
        hasChildModalOpen={scannerOpen}
      >
        <form onSubmit={handleSingleSubmit} aria-busy={singleSaving}>
          <fieldset disabled={singleSaving} className="space-y-4">
            {singleErr && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-signal/40 bg-signal/5 px-3 py-2 text-xs font-medium text-signal"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-signal" aria-hidden="true" />
                {singleErr}
              </div>
            )}

            <div>
              <label
                htmlFor="single-type"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Tipo
              </label>
              <select
                id="single-type"
                value={singleType}
                onChange={(e) => setSingleType(e.target.value as EquipmentType)}
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              >
                <option value="chromebook">Chromebook</option>
                <option value="charger">Carregador</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="single-code"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Código *
              </label>
              <div className="flex gap-2">
                <input
                  id="single-code"
                  type="text"
                  required
                  spellCheck={false}
                  maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                  value={singleCode}
                  onChange={(e) => setSingleCode(e.target.value)}
                  placeholder="Código ou leia o QR"
                  className="min-h-11 min-w-0 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-ink/5"
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  QR
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="single-model"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Modelo (opcional)
              </label>
              <input
                id="single-model"
                type="text"
                value={singleModel}
                onChange={(e) => setSingleModel(e.target.value)}
                placeholder="Ex.: Lenovo 100e"
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              />
            </div>

            <div>
              <label
                htmlFor="single-serial"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Nº de série ou patrimônio (opcional)
              </label>
              <input
                id="single-serial"
                type="text"
                spellCheck={false}
                value={singleSerial}
                onChange={(e) => setSingleSerial(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              />
            </div>

            {singleType === 'chromebook' && (
              <div>
                <label
                  htmlFor="single-eq-wmac"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Endereço MAC (WMAC)
                </label>
                <input
                  id="single-eq-wmac"
                  type="text"
                  spellCheck={false}
                  maxLength={40}
                  value={singleWmac}
                  onChange={(e) => setSingleWmac(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="single-notes"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                Observações (opcional)
              </label>
              <input
                id="single-notes"
                type="text"
                value={singleNotes}
                onChange={(e) => setSingleNotes(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeSingleModal}
                className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-surface px-4 text-xs font-medium text-ink-2 hover:bg-ink/5"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-lg bg-inverse px-4 text-xs font-medium text-on-inverse hover:bg-inverse/80"
              >
                {singleSaving ? 'Salvando…' : 'Salvar equipamento'}
              </button>
            </div>
          </fieldset>
        </form>
      </Modal>

      {/* Modal Importar Planilha */}
      <Modal
        open={importOpen}
        onClose={closeImportModal}
        title="Importar equipamentos (.xlsx / .csv)"
        titleId="import-eq-modal-title"
        closeLabel="Fechar importação"
        maxWidthClass="max-w-lg"
        disableClose={importing}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-ink-2">
            Colunas aceitas: Tipo, Código, Modelo, WMAC e Observações.
          </p>

          <div>
            <button
              type="button"
              disabled={downloadingTemplate || importing}
              onClick={() => void handleDownloadImportTemplate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink hover:bg-ink/5 disabled:opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              {downloadingTemplate ? 'Gerando modelo…' : 'Baixar planilha modelo (.xlsx)'}
            </button>
          </div>

          <div>
            <label
              htmlFor="import-default-type"
              className="mb-1 block text-xs font-medium text-ink-2"
            >
              Tipo padrão (se a coluna Tipo estiver vazia)
            </label>
            <select
              id="import-default-type"
              value={importDefaultType}
              onChange={(e) => void handleImportDefaultTypeChange(e)}
              className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/35"
            >
              <option value="chromebook">Chromebook</option>
              <option value="charger">Carregador</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="import-file-input"
              className="mb-1 block text-xs font-medium text-ink-2"
            >
              Arquivo da planilha (.xlsx ou .csv)
            </label>
            <input
              id="import-file-input"
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => void handleImportFileChange(e)}
              className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink file:mr-3 file:rounded-md file:border-0 file:bg-inverse file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-on-inverse hover:file:bg-inverse/80"
            />
          </div>

          {importParsing && (
            <p role="status" className="text-xs text-ink-2">
              Lendo planilha…
            </p>
          )}

          {importParseResult && !importParsing && (
            <div className="space-y-3 rounded-lg border border-line bg-sunken p-3.5 text-xs">
              <p className="font-semibold tabular-nums text-ink">
                {importParseResult.items.length} equipamento(s) válido(s) pronto(s) para importar
                {importParseResult.duplicateCount > 0
                  ? ` (${importParseResult.duplicateCount} duplicado(s) ignorado(s))`
                  : ''}
              </p>

              {importParseResult.items.length > 0 && (
                <ul className="space-y-1 rounded-md border border-line bg-surface p-2.5 text-[11px] text-ink-2">
                  {importParseResult.items.slice(0, 8).map((item) => (
                    <li key={`${item.type}:${item.code}`}>
                      {item.type === 'chromebook' ? 'Chromebook' : 'Carregador'}{' '}
                      <span className="font-mono font-semibold text-ink">
                        {item.code}
                      </span>
                      {item.model ? `, ${item.model}` : ''}
                      {item.wmac ? `, ${item.wmac}` : ''}
                    </li>
                  ))}
                  {importParseResult.items.length > 8 && (
                    <li className="text-ink-3">
                      + {importParseResult.items.length - 8} equipamento(s)…
                    </li>
                  )}
                </ul>
              )}

              {importParseResult.errors.length > 0 && (
                <div
                  role="alert"
                  className="rounded-md border border-signal/40 bg-signal/5 p-3 text-signal"
                >
                  <p className="mb-1 font-semibold">
                    {importParseResult.errors.length} linha(s) com erro:
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                    {importParseResult.errors.slice(0, 8).map((err, idx) => (
                      <li key={`${err.row}-${idx}`}>
                        {err.row > 0 ? `Linha ${err.row}: ${err.reason}` : err.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {importStatus && (
            <div
              role={importStatus.type === 'error' ? 'alert' : 'status'}
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                importStatus.type === 'error'
                  ? 'border-signal/40 bg-signal/5 text-signal'
                  : 'border-line bg-sunken text-ink'
              }`}
            >
              {importStatus.text}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={importing}
              onClick={closeImportModal}
              className="inline-flex min-h-11 items-center rounded-lg border border-line-strong bg-surface px-4 text-xs font-medium text-ink-2 hover:bg-ink/5 disabled:opacity-50"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={
                importing ||
                importParsing ||
                !onImportEquipments ||
                !importParseResult ||
                importParseResult.items.length === 0
              }
              onClick={() => void handleConfirmImport()}
              className="inline-flex min-h-11 items-center rounded-lg bg-inverse px-4 text-xs font-medium tabular-nums text-on-inverse hover:bg-inverse/80 disabled:opacity-50"
            >
              {importing
                ? 'Importando…'
                : `Confirmar importação (${importParseResult?.items.length ?? 0})`}
            </button>
          </div>
        </div>
      </Modal>

      <QrScannerModal
        open={scannerOpen}
        title="Ler QR do equipamento"
        onClose={() => setScannerOpen(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          if (!parsed.valid) {
            setSingleErr('QR inválido. Use até 40 caracteres alfanuméricos.');
            return;
          }
          setSingleErr(null);
          if (parsed.detectedType) setSingleType(parsed.detectedType);
          setSingleCode(parsed.code);
        }}
      />

    </div>
  );
};
