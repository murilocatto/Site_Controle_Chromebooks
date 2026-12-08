import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BatteryCharging,
  Download,
  Laptop,
  Layers,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Assignment, Equipment, EquipmentType } from '../types';
import { buildInventoryViewData } from '../features/inventory/inventoryDomain';
import {
  MAX_EQUIPMENT_CODE_LENGTH,
  parseStrictTagNumber,
} from '../shared/schemas/inventory';
import {
  extractEquipmentCode,
  getEquipmentLabel,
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
  onOpenEquipment: (eq: Equipment) => void;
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
  onDeleteEquipments: (equipmentIds: string[]) => void | Promise<void>;
  canDelete?: boolean;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  equipments,
  assignments,
  initialFilter = 'all',
  onOpenEquipment,
  onBatchCreate,
  onCreateSingle,
  onImportEquipments,
  onDeleteEquipments,
  canDelete = false,
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | EquipmentType>('all');
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter);
  const [search, setSearch] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modal Cadastro em Lote
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchType, setBatchType] = useState<EquipmentType>('charger');
  const [batchStart, setBatchStart] = useState('');
  const [batchEnd, setBatchEnd] = useState('');
  const [batchModel, setBatchModel] = useState('');
  const [batchMsg, setBatchMsg] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  // Modal Cadastro Unitário
  const [singleOpen, setSingleOpen] = useState(false);
  const [singleType, setSingleType] = useState<EquipmentType>('chromebook');
  const [singleCode, setSingleCode] = useState('');
  const [singleModel, setSingleModel] = useState('');
  const [singleSerial, setSingleSerial] = useState('');
  const [singleWmac, setSingleWmac] = useState('');
  const [singleNotes, setSingleNotes] = useState('');
  const [singleErr, setSingleErr] = useState<string | null>(null);

  // Modal Importação de Planilha (.xlsx / .csv)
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
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const batchCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const singleCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const importCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (batchOpen) {
      batchCloseBtnRef.current?.focus();
    }
  }, [batchOpen]);

  useEffect(() => {
    if (singleOpen) {
      singleCloseBtnRef.current?.focus();
    }
  }, [singleOpen]);

  useEffect(() => {
    if (importOpen) {
      importCloseBtnRef.current?.focus();
    }
  }, [importOpen]);

  const closeBatchModal = () => {
    setBatchOpen(false);
    previousFocusRef.current?.focus();
    previousFocusRef.current = null;
  };

  const closeSingleModal = () => {
    setSingleOpen(false);
    setSingleWmac('');
    previousFocusRef.current?.focus();
    previousFocusRef.current = null;
  };

  const closeImportModal = () => {
    setImportOpen(false);
    setImportFile(null);
    setImportParseResult(null);
    setImportStatus(null);
    previousFocusRef.current?.focus();
    previousFocusRef.current = null;
  };

  useEffect(() => {
    if (!batchOpen && !singleOpen && !importOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || scannerOpen) return;
      if (singleOpen) {
        setSingleOpen(false);
        setSingleWmac('');
      } else if (batchOpen) {
        setBatchOpen(false);
      } else if (importOpen) {
        setImportOpen(false);
        setImportFile(null);
        setImportParseResult(null);
        setImportStatus(null);
      }
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [batchOpen, singleOpen, importOpen, scannerOpen]);

  const { assignmentById, filteredList, counts } = useMemo(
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

  const filteredChromebooks = useMemo(
    () => filteredList.filter((eq) => eq.type === 'chromebook'),
    [filteredList]
  );

  const filteredChargers = useMemo(
    () => filteredList.filter((eq) => eq.type === 'charger'),
    [filteredList]
  );

  const selectGroup = (items: Equipment[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      items.forEach((item) => next.add(item.id));
      return next;
    });
  };

  const renderEquipmentCard = (eq: Equipment) => {
    const asgId = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
    const asg = asgId ? assignmentById.get(asgId) : undefined;
    const tags = getIncompleteTags(asg);
    const isSelected = selectedIds.has(eq.id);

    const toggleSelect = () => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(eq.id)) next.delete(eq.id);
        else next.add(eq.id);
        return next;
      });
    };

    return (
      <div
        key={eq.id}
        className={`flex flex-col justify-between rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
          isSelected
            ? 'border-anglo-red ring-2 ring-anglo-red/20'
            : 'border-slate-200 hover:border-anglo-blue'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          {canDelete && selectionMode && (
            <label className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={toggleSelect}
                aria-label={`Selecionar ${getEquipmentLabel(eq)}`}
                className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 text-anglo-red focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              />
            </label>
          )}

          <button
            type="button"
            onClick={() => (selectionMode ? toggleSelect() : onOpenEquipment(eq))}
            className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    eq.type === 'chromebook'
                      ? 'bg-blue-50 text-anglo-navy'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {eq.type === 'chromebook' ? (
                    <Laptop className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <BatteryCharging className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <span className="font-mono text-sm font-extrabold text-anglo-navy">
                    {eq.code}
                  </span>
                  <p className="truncate text-[11px] text-slate-600">{eq.model}</p>
                </div>
              </div>

              <span
                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                  eq.status
                )}`}
              >
                {getStatusLabel(eq.status)}
              </span>
            </div>

            {asg ? (
              <div className="w-full rounded-xl bg-slate-50 p-2.5 text-xs">
                <p className="font-bold text-slate-900">{asg.borrowerName}</p>
                <p className="text-[11px] text-slate-600">
                  {asg.classOrSector || 'Sem turma/setor'}
                  {asg.ra ? ` • RA ${asg.ra}` : ''}
                </p>
                {eq.linkedReserveEquipmentId && (
                  <p className="mt-1 text-[11px] font-bold text-amber-800">
                    Reserva em uso: {extractEquipmentCode(eq.linkedReserveEquipmentId)}
                  </p>
                )}
                {asg.linkedFixedEquipmentId && (
                  <p className="mt-1 text-[11px] font-bold text-rose-700">
                    Fixo em manutenção: {extractEquipmentCode(asg.linkedFixedEquipmentId)}
                  </p>
                )}
                {tags.length > 0 && (
                  <div className="mt-1.5">
                    <IncompleteTags tags={tags} />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs font-medium text-slate-600">Sem vínculo ativo</p>
            )}
          </button>

          {canDelete && !selectionMode && (
            <button
              type="button"
              title={`Excluir ${getEquipmentLabel(eq)}`}
              onClick={() => {
                const warn =
                  eq.status !== 'available'
                    ? '\n\nAtenção: este item possui um vínculo/status ativo que também será removido.'
                    : '';
                if (
                  window.confirm(
                    `Excluir ${getEquipmentLabel(eq)} do inventário?${warn}`
                  )
                ) {
                  onDeleteEquipments([eq.id]);
                }
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir
            </button>
          )}
        </div>
      </div>
    );
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = parseStrictTagNumber(batchStart);
    const end = parseStrictTagNumber(batchEnd);
    if (s === null || end === null) {
      setBatchMsg({
        type: 'error',
        text: 'Informe códigos inteiros positivos válidos.',
      });
      return;
    }
    const res = await onBatchCreate(batchType, s, end, batchModel);
    if (res.error) {
      setBatchMsg({ type: 'error', text: res.error });
      return;
    }
    setBatchMsg({
      type: 'success',
      text: `Concluído! ${res.created} item(ns) criado(s) e ${res.skipped} já existente(s) ignorado(s).`,
    });
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
    <div className="space-y-5">
      {/* Barra Superior */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Inventário Geral
          </h2>
          <p className="text-xs text-slate-600">
            Clique em qualquer Chromebook ou carregador para abrir a Ficha Detalhada.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canDelete && (
            <button
              type="button"
              onClick={() => {
                setSelectionMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-bold transition ${
                selectionMode
                  ? 'border-rose-300 bg-rose-50 text-rose-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {selectionMode ? 'Cancelar Seleção' : 'Excluir Vários'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              previousFocusRef.current = document.activeElement as HTMLElement | null;
              setImportFile(null);
              setImportParseResult(null);
              setImportStatus(null);
              setImportDefaultType('chromebook');
              setImportOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar Planilha
          </button>

          <button
            type="button"
            onClick={() => {
              previousFocusRef.current = document.activeElement as HTMLElement | null;
              setBatchMsg(null);
              setBatchOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-anglo-navy bg-white px-4 py-2.5 text-xs font-bold text-anglo-navy transition hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
            Cadastrar em Lote
          </button>

          <button
            type="button"
            onClick={() => {
              previousFocusRef.current = document.activeElement as HTMLElement | null;
              setSingleErr(null);
              setSingleWmac('');
              setSingleOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo Equipamento
          </button>
        </div>
      </div>

      {canDelete && selectionMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-rose-900">
              {selectedIds.size} item(ns) selecionado(s)
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(new Set(filteredList.map((item) => item.id)))
              }
              className="inline-flex min-h-[44px] items-center rounded-lg border border-rose-200 bg-white px-3 py-1.5 font-bold text-rose-800 hover:bg-rose-100"
            >
              Selecionar todos filtrados ({filteredList.length})
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="inline-flex min-h-[44px] items-center rounded-lg px-3 py-1.5 font-semibold text-rose-700 hover:underline"
              >
                Limpar seleção
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => {
              if (
                window.confirm(
                  `Excluir permanentemente ${selectedIds.size} equipamento(s) selecionado(s)?\n(Você ainda poderá desfazer pelo botão "Desfazer último lançamento".)`
                )
              ) {
                onDeleteEquipments(Array.from(selectedIds));
                setSelectedIds(new Set());
                setSelectionMode(false);
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-red px-4 py-2 font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir Selecionados ({selectedIds.size})
          </button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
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
              onClick={() => setTypeFilter(val)}
              className={`inline-flex min-h-[44px] items-center rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                typeFilter === val
                  ? 'bg-anglo-navy text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <select
            id="inventory-status-filter"
            name="statusFilter"
            aria-label="Filtrar por status do equipamento"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
          >
            <option value="all">Todos os Status</option>
            <option value="available">Disponível</option>
            <option value="fixed_in_use">Fixo em Uso</option>
            <option value="reserve_in_use">Reserva em Uso</option>
            <option value="maintenance">Em Manutenção</option>
            <option value="incomplete">Cadastros Incompletos</option>
          </select>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              id="inventory-search"
              name="inventorySearch"
              type="text"
              aria-label="Buscar por código, aluno ou RA"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, aluno, RA ou turma..."
              className="min-h-[44px] w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
            />
          </div>
        </div>
      </div>

      {/* Seções Separadas: Chromebooks e Carregadores */}
      {(typeFilter === 'all' || typeFilter === 'chromebook') && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-anglo-navy text-white">
                <Laptop className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-anglo-navy">
                  Chromebooks ({filteredChromebooks.length})
                </h3>
                <p className="text-xs text-slate-600">
                  Equipamentos principais cadastrados
                </p>
              </div>
            </div>
            {selectionMode && filteredChromebooks.length > 0 && (
              <button
                type="button"
                onClick={() => selectGroup(filteredChromebooks)}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                Selecionar todos os Chromebooks ({filteredChromebooks.length})
              </button>
            )}
          </div>

          {filteredChromebooks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-8 text-center text-xs font-medium text-slate-600">
              Nenhum Chromebook encontrado com os filtros atuais.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredChromebooks.map(renderEquipmentCard)}
            </div>
          )}
        </section>
      )}

      {(typeFilter === 'all' || typeFilter === 'charger') && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-white">
                <BatteryCharging className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Carregadores ({filteredChargers.length})
                </h3>
                <p className="text-xs text-slate-600">
                  Fontes e carregadores cadastrados
                </p>
              </div>
            </div>
            {selectionMode && filteredChargers.length > 0 && (
              <button
                type="button"
                onClick={() => selectGroup(filteredChargers)}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
              >
                Selecionar todos os Carregadores ({filteredChargers.length})
              </button>
            )}
          </div>

          {filteredChargers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-8 text-center text-xs font-medium text-slate-600">
              Nenhum carregador encontrado com os filtros atuais.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredChargers.map(renderEquipmentCard)}
            </div>
          )}
        </section>
      )}

      {/* Modal Cadastro em Lote */}
      {batchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-create-modal-title"
            className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
              <h3 id="batch-create-modal-title" className="text-base font-extrabold">
                Cadastro em Lote
              </h3>
              <button
                ref={batchCloseBtnRef}
                type="button"
                onClick={closeBatchModal}
                aria-label="Fechar modal de cadastro em lote"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleBatchSubmit} noValidate className="flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <label
                  htmlFor="batch-type"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Tipo de Equipamento
                </label>
                <select
                  id="batch-type"
                  value={batchType}
                  onChange={(e) => setBatchType(e.target.value as EquipmentType)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  <option value="charger">Carregadores</option>
                  <option value="chromebook">Chromebooks</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="batch-start"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    Código Inicial
                  </label>
                  <input
                    id="batch-start"
                    type="number"
                    min={1}
                    required
                    value={batchStart}
                    onChange={(e) => setBatchStart(e.target.value)}
                    placeholder="Início"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="batch-end"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    Código Final
                  </label>
                  <input
                    id="batch-end"
                    type="number"
                    min={1}
                    required
                    value={batchEnd}
                    onChange={(e) => setBatchEnd(e.target.value)}
                    placeholder="Fim"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                Gera uma sequência numérica contínua (útil para adesivos numerados).
              </p>

              <div>
                <label
                  htmlFor="batch-model"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Modelo Padrão (opcional)
                </label>
                <input
                  id="batch-model"
                  type="text"
                  value={batchModel}
                  onChange={(e) => setBatchModel(e.target.value)}
                  placeholder={
                    batchType === 'charger'
                      ? 'Carregador USB-C 45W'
                      : 'Samsung Chromebook 4'
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              {batchMsg && (
                <div
                  role={batchMsg.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    batchMsg.type === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-700'
                      : 'border-blue-200 bg-blue-50 text-anglo-navy'
                  }`}
                >
                  {batchMsg.text}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeBatchModal}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-navy px-4 py-2 text-xs font-bold text-white hover:bg-anglo-blue"
                >
                  Gerar Lote
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cadastro Unitário */}
      {singleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="single-create-modal-title"
            className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
              <h3 id="single-create-modal-title" className="text-base font-extrabold">
                Cadastrar Equipamento
              </h3>
              <button
                ref={singleCloseBtnRef}
                type="button"
                onClick={closeSingleModal}
                aria-label="Fechar modal de cadastro de equipamento"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSingleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
              {singleErr && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {singleErr}
                </div>
              )}

              <div>
                <label
                  htmlFor="single-type"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Tipo
                </label>
                <select
                  id="single-type"
                  value={singleType}
                  onChange={(e) => setSingleType(e.target.value as EquipmentType)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  <option value="chromebook">Chromebook</option>
                  <option value="charger">Carregador</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="single-code"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Código do Equipamento *
                </label>
                <div className="flex gap-2">
                  <input
                    id="single-code"
                    type="text"
                    required
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={singleCode}
                    onChange={(e) => setSingleCode(e.target.value)}
                    placeholder="Código ou leia o QR"
                    className="min-h-[44px] min-w-0 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-anglo-navy px-3 py-2 text-xs font-bold text-white hover:bg-anglo-blue"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    Ler QR
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="single-model"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Modelo (opcional)
                </label>
                <input
                  id="single-model"
                  type="text"
                  value={singleModel}
                  onChange={(e) => setSingleModel(e.target.value)}
                  placeholder="Ex: Lenovo 100e"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              <div>
                <label
                  htmlFor="single-serial"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Nº de Série / Patrimônio (opcional)
                </label>
                <input
                  id="single-serial"
                  type="text"
                  value={singleSerial}
                  onChange={(e) => setSingleSerial(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              {singleType === 'chromebook' && (
                <div>
                  <label
                    htmlFor="single-eq-wmac"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    Endereço MAC (WMAC) (opcional)
                  </label>
                  <input
                    id="single-eq-wmac"
                    type="text"
                    maxLength={40}
                    value={singleWmac}
                    onChange={(e) => setSingleWmac(e.target.value)}
                    placeholder="Ex.: AA:BB:CC:DD:EE:FF (opcional)"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="single-notes"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Observações (opcional)
                </label>
                <input
                  id="single-notes"
                  type="text"
                  value={singleNotes}
                  onChange={(e) => setSingleNotes(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeSingleModal}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-navy px-4 py-2 text-xs font-bold text-white hover:bg-anglo-blue"
                >
                  Salvar Equipamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Importar Equipamentos (.xlsx / .csv) */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-eq-modal-title"
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
              <h3 id="import-eq-modal-title" className="text-base font-extrabold">
                Importar Equipamentos (.xlsx / .csv)
              </h3>
              <button
                ref={importCloseBtnRef}
                type="button"
                onClick={closeImportModal}
                aria-label="Fechar modal de importação de equipamentos"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <p className="text-xs leading-relaxed text-slate-600">
                Importe Chromebooks e carregadores de uma planilha .xlsx ou .csv (colunas:
                Tipo, Código, Modelo, WMAC, Observações).
              </p>

              <div>
                <button
                  type="button"
                  disabled={downloadingTemplate || importing}
                  onClick={() => void handleDownloadImportTemplate()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-anglo-navy transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {downloadingTemplate
                    ? 'Gerando planilha modelo...'
                    : 'Baixar Planilha Modelo (.xlsx)'}
                </button>
              </div>

              <div>
                <label
                  htmlFor="import-default-type"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Tipo padrão (quando a coluna Tipo estiver ausente)
                </label>
                <select
                  id="import-default-type"
                  value={importDefaultType}
                  onChange={(e) => void handleImportDefaultTypeChange(e)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  <option value="chromebook">Chromebook</option>
                  <option value="charger">Carregador</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="import-file-input"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Arquivo da planilha (.xlsx ou .csv)
                </label>
                <input
                  id="import-file-input"
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => void handleImportFileChange(e)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 file:mr-3 file:rounded-lg file:border-0 file:bg-anglo-navy file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white hover:file:bg-anglo-blue focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              {importParsing && (
                <p className="text-xs font-semibold text-slate-600">
                  Lendo planilha...
                </p>
              )}

              {importParseResult && !importParsing && (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <p className="font-extrabold text-slate-900">
                    {importParseResult.items.length} equipamento(s) válido(s) pronto(s)
                    para importar
                    {importParseResult.duplicateCount > 0
                      ? ` (${importParseResult.duplicateCount} duplicado(s) na planilha ignorado(s))`
                      : ''}
                  </p>

                  {importParseResult.items.length > 0 && (
                    <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] text-slate-700">
                      {importParseResult.items.slice(0, 8).map((item) => (
                        <li key={`${item.type}:${item.code}`} className="font-medium">
                          {item.type === 'chromebook' ? 'Chromebook' : 'Carregador'} •{' '}
                          <span className="font-mono font-bold text-anglo-navy">
                            {item.code}
                          </span>
                          {item.model ? ` • ${item.model}` : ''}
                          {item.wmac ? ` • ${item.wmac}` : ''}
                        </li>
                      ))}
                      {importParseResult.items.length > 8 && (
                        <li className="font-semibold text-slate-600">
                          + {importParseResult.items.length - 8} equipamento(s)...
                        </li>
                      )}
                    </ul>
                  )}

                  {importParseResult.errors.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900"
                    >
                      <p className="mb-1 font-extrabold">
                        {importParseResult.errors.length} linha(s) com erro na planilha:
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                        {importParseResult.errors.slice(0, 8).map((err, idx) => (
                          <li key={`${err.row}-${idx}`}>
                            {err.row > 0
                              ? `Linha ${err.row}: ${err.reason}`
                              : err.reason}
                          </li>
                        ))}
                        {importParseResult.errors.length > 8 && (
                          <li>
                            + {importParseResult.errors.length - 8} erro(s) adicional(is).
                          </li>
                        )}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {importStatus && (
                <div
                  role={importStatus.type === 'error' ? 'alert' : 'status'}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                    importStatus.type === 'error'
                      ? 'border-rose-300 bg-rose-50 text-rose-900'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  {importStatus.text}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={closeImportModal}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-navy px-4 py-2 text-xs font-bold text-white hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {importing
                    ? 'Importando...'
                    : `Confirmar Importação (${importParseResult?.items.length ?? 0})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <QrScannerModal
        open={scannerOpen}
        title="Ler QR Code para Novo Cadastro"
        onClose={() => setScannerOpen(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          if (!parsed.valid) {
            setSingleErr('QR Code inválido: informe um código alfanumérico válido (até 40 caracteres).');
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
