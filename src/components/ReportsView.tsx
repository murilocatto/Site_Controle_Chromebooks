import React, { useMemo, useState } from 'react';
import {
  Archive,
  FileSpreadsheet,
  FileText,
  Search,
  Trash2,
} from 'lucide-react';
import { getReturnConditionLabel } from '../features/deliveries/contractTemplates';
import { ConfirmDialog, type ConfirmDialogState } from '../shared/components/ConfirmDialog';
import { Assignment, Equipment, EquipmentStatus, HistoryEntry } from '../types';
import {
  extractEquipmentCode,
  formatDateTimeBR,
  getProfileLabel,
} from '../utils/formatters';
import {
  ContractsBundleType,
  exportByClassExcel,
  exportByClassPdf,
  exportContractsBundlePdf,
  exportContractsBundleZip,
  exportContractsSummaryExcel,
  exportFixedDeliveryContractPdf,
  exportFixedReturnContractPdf,
  exportGeneralExcel,
  exportGeneralPdf,
  exportIndividualPdf,
  formatLocalDateStamp,
} from '../utils/reports';

interface ReportsViewProps {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  canDelete?: boolean;
  onDeleteAssignmentPrompt: (asg: Assignment) => void;
  onDeleteReturnedAssignments?: (
    assignmentIds: string[]
  ) => Promise<{ ok: boolean; deleted: number; error?: string }>;
}

type ContractStatusFilter = 'all' | 'active' | 'returned' | 'issues' | 'unsigned';

const CONTRACT_FILTER_PILLS: Array<{ id: ContractStatusFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'active', label: 'Contratos Ativos' },
  { id: 'returned', label: 'Devoluções' },
  { id: 'issues', label: 'Com Avaria / Pendência' },
  { id: 'unsigned', label: 'Sem Assinatura' },
];

function resolveCode(
  equipmentId: string | null | undefined,
  equipmentById: Map<string, Equipment>
): string {
  if (!equipmentId) return '';
  const eq = equipmentById.get(equipmentId);
  if (eq?.code) return eq.code;
  return extractEquipmentCode(equipmentId) || equipmentId;
}

function getLocalStampForIso(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatLocalDateStamp(d);
}

function getLocalYear(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return String(d.getFullYear());
}

function safeDateTimeLabel(iso: string | null | undefined): string {
  if (!iso) return 'Sem data';
  const formatted = formatDateTimeBR(iso);
  return formatted === '—' ? 'Sem data' : formatted;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  equipments,
  assignments,
  history,
  canDelete = false,
  onDeleteAssignmentPrompt,
  onDeleteReturnedAssignments,
}) => {
  const [contractStatusFilter, setContractStatusFilter] =
    useState<ContractStatusFilter>('all');
  const [contractsSearch, setContractsSearch] = useState('');
  const [contractsClass, setContractsClass] = useState('ALL');
  const [contractsYear, setContractsYear] = useState('ALL');
  const [contractsFrom, setContractsFrom] = useState('');
  const [contractsTo, setContractsTo] = useState('');
  const [bundleType, setBundleType] = useState<ContractsBundleType>('both');
  const [showAllContracts, setShowAllContracts] = useState(false);
  const [rawSelectedReturnedIds, setRawSelectedReturnedIds] = useState<string[]>([]);
  const [cleanupStatus, setCleanupStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [individualTab, setIndividualTab] = useState<'active' | 'returned'>('active');
  const [individualSearch, setIndividualSearch] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');

  const [generalStatusFilter, setGeneralStatusFilter] = useState<'all' | EquipmentStatus>('all');
  const [selectedClass, setSelectedClass] = useState('ALL');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const ctx = useMemo(
    () => ({ equipments, assignments, history }),
    [equipments, assignments, history]
  );

  const kpis = useMemo(() => {
    const fixedActive = assignments.filter((a) => a.active && a.mode === 'fixed').length;
    const reserveActive = assignments.filter(
      (a) => a.active && a.mode === 'reserve'
    ).length;
    const returnsCompleted = assignments.filter(
      (a) => a.mode === 'fixed' && !a.active && Boolean(a.returnedAt)
    ).length;
    const unsignedActive = assignments.filter(
      (a) => a.active && !a.signatureDataUrl && !a.signaturePath
    ).length;
    const issuesCount = assignments.filter(
      (a) =>
        a.mode === 'fixed' &&
        !a.active &&
        Boolean(a.returnCondition && a.returnCondition !== 'good')
    ).length;

    return {
      totalEquipments: equipments.length,
      fixedActive,
      reserveActive,
      returnsCompleted,
      unsignedActive,
      issuesCount,
    };
  }, [equipments.length, assignments]);

  const fixedAssignments = useMemo(() => {
    return assignments
      .filter((a) => a.mode === 'fixed')
      .sort((a, b) => {
        const dateA = a.returnedAt ?? a.deliveredAt;
        const dateB = b.returnedAt ?? b.deliveredAt;
        return dateB.localeCompare(dateA);
      });
  }, [assignments]);

  const contractClassesList = useMemo(() => {
    const set = new Set<string>();
    fixedAssignments.forEach((a) => {
      set.add(a.classOrSector.trim() || 'Sem Turma / Setor');
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [fixedAssignments]);

  const contractYearsList = useMemo(() => {
    const years = new Set<string>();
    fixedAssignments.forEach((a) => {
      const delYear = getLocalYear(a.deliveredAt);
      if (delYear) years.add(delYear);
      const retYear = getLocalYear(a.returnedAt);
      if (retYear) years.add(retYear);
    });
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [fixedAssignments]);

  const effectiveContractsClass =
    contractsClass !== 'ALL' && contractClassesList.includes(contractsClass)
      ? contractsClass
      : 'ALL';

  const effectiveContractsYear =
    contractsYear !== 'ALL' && contractYearsList.includes(contractsYear)
      ? contractsYear
      : 'ALL';

  const hasActiveContractFilters =
    contractStatusFilter !== 'all' ||
    contractsSearch.trim() !== '' ||
    effectiveContractsClass !== 'ALL' ||
    effectiveContractsYear !== 'ALL' ||
    contractsFrom !== '' ||
    contractsTo !== '';

  const filteredContracts = useMemo(() => {
    const query = contractsSearch.trim().toLowerCase();
    return fixedAssignments.filter((a) => {
      const isReturned = !a.active && Boolean(a.returnedAt);
      const hasIssue =
        isReturned && Boolean(a.returnCondition && a.returnCondition !== 'good');
      const isUnsigned = !a.signatureDataUrl && !a.signaturePath;

      if (contractStatusFilter === 'active' && !a.active) return false;
      if (contractStatusFilter === 'returned' && !isReturned) return false;
      if (contractStatusFilter === 'issues' && !hasIssue) return false;
      if (contractStatusFilter === 'unsigned' && !isUnsigned) return false;

      const classLabel = a.classOrSector.trim() || 'Sem Turma / Setor';
      if (effectiveContractsClass !== 'ALL' && classLabel !== effectiveContractsClass)
        return false;

      if (effectiveContractsYear !== 'ALL') {
        const delYear = getLocalYear(a.deliveredAt);
        const retYear = getLocalYear(a.returnedAt);
        if (delYear !== effectiveContractsYear && retYear !== effectiveContractsYear)
          return false;
      }

      if (contractsFrom || contractsTo) {
        const refStamp = getLocalStampForIso(
          contractStatusFilter === 'returned' ? a.returnedAt : (a.returnedAt ?? a.deliveredAt)
        );
        if (!refStamp) return false;
        if (contractsFrom && refStamp < contractsFrom) return false;
        if (contractsTo && refStamp > contractsTo) return false;
      }

      if (query) {
        const chromeCode = resolveCode(a.equipmentId, equipmentById).toLowerCase();
        const chargerCode = resolveCode(a.chargerId, equipmentById).toLowerCase();
        const eq = equipmentById.get(a.equipmentId);
        const matches =
          a.borrowerName.toLowerCase().includes(query) ||
          a.ra.toLowerCase().includes(query) ||
          a.classOrSector.toLowerCase().includes(query) ||
          chromeCode.includes(query) ||
          chargerCode.includes(query) ||
          (eq?.model ?? '').toLowerCase().includes(query) ||
          (eq?.wmac ?? '').toLowerCase().includes(query);
        if (!matches) return false;
      }

      return true;
    });
  }, [
    fixedAssignments,
    contractStatusFilter,
    effectiveContractsClass,
    effectiveContractsYear,
    contractsFrom,
    contractsTo,
    contractsSearch,
    equipmentById,
  ]);

  const returnedInFilteredContracts = useMemo(
    () => filteredContracts.filter((a) => !a.active && Boolean(a.returnedAt)),
    [filteredContracts]
  );

  const returnedInFilteredIds = useMemo(
    () => new Set(returnedInFilteredContracts.map((a) => a.id)),
    [returnedInFilteredContracts]
  );

  const selectedReturnedIds = useMemo(
    () => rawSelectedReturnedIds.filter((id) => returnedInFilteredIds.has(id)),
    [rawSelectedReturnedIds, returnedInFilteredIds]
  );

  const activeContractsCount = useMemo(
    () => filteredContracts.filter((a) => a.active).length,
    [filteredContracts]
  );
  const returnedContractsCount = returnedInFilteredContracts.length;

  const applicableBundleDocsCount = useMemo(() => {
    if (bundleType === 'delivery') return filteredContracts.length;
    if (bundleType === 'return') return returnedContractsCount;
    return filteredContracts.length + returnedContractsCount;
  }, [bundleType, filteredContracts.length, returnedContractsCount]);

  const visibleContracts = showAllContracts
    ? filteredContracts
    : filteredContracts.slice(0, 25);

  const contractFilterLabel = useMemo(() => {
    const parts: string[] = [];
    const pill = CONTRACT_FILTER_PILLS.find((p) => p.id === contractStatusFilter);
    if (pill && pill.id !== 'all') parts.push(pill.label);
    if (effectiveContractsClass !== 'ALL')
      parts.push(`Turma: ${effectiveContractsClass}`);
    if (effectiveContractsYear !== 'ALL')
      parts.push(`Ano: ${effectiveContractsYear}`);
    if (contractsFrom || contractsTo) {
      parts.push(`Período: ${contractsFrom || 'Início'} até ${contractsTo || 'Hoje'}`);
    }
    if (contractsSearch.trim()) parts.push(`Busca: "${contractsSearch.trim()}"`);
    return parts.length > 0 ? parts.join(' | ') : 'Todos os registros';
  }, [
    contractStatusFilter,
    effectiveContractsClass,
    effectiveContractsYear,
    contractsFrom,
    contractsTo,
    contractsSearch,
  ]);

  const activePeople = useMemo(() => {
    return assignments
      .filter((a) => a.active)
      .sort((a, b) => a.borrowerName.localeCompare(b.borrowerName, 'pt-BR'));
  }, [assignments]);

  const returnedPeople = useMemo(() => {
    return assignments
      .filter((a) => !a.active && Boolean(a.returnedAt))
      .sort((a, b) => (b.returnedAt ?? '').localeCompare(a.returnedAt ?? ''));
  }, [assignments]);

  const tabPeople = individualTab === 'active' ? activePeople : returnedPeople;

  const filteredPeople = useMemo(() => {
    const query = individualSearch.trim().toLowerCase();
    if (!query) return tabPeople;
    return tabPeople.filter((a) => {
      const code = resolveCode(a.equipmentId, equipmentById).toLowerCase();
      return (
        a.borrowerName.toLowerCase().includes(query) ||
        a.ra.toLowerCase().includes(query) ||
        a.classOrSector.toLowerCase().includes(query) ||
        code.includes(query)
      );
    });
  }, [tabPeople, individualSearch, equipmentById]);

  const selectedPerson = useMemo(
    () => tabPeople.find((a) => a.id === selectedAssignmentId) ?? null,
    [tabPeople, selectedAssignmentId]
  );

  const classesList = useMemo(() => {
    const set = new Set<string>();
    assignments
      .filter((a) => a.active)
      .forEach((a) => {
        set.add(a.classOrSector.trim() || 'Sem Turma / Setor');
      });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [assignments]);

  const runAsync = async (key: string, fn: () => Promise<void> | void) => {
    if (busyKey) return;
    setExportError(null);
    setBusyKey(key);
    try {
      await fn();
    } catch (err) {
      setExportError(
        err instanceof Error && err.message
          ? `Não foi possível gerar o relatório: ${err.message}`
          : 'Não foi possível gerar o relatório. Tente novamente.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearContractFilters = () => {
    setContractStatusFilter('all');
    setContractsSearch('');
    setContractsClass('ALL');
    setContractsYear('ALL');
    setContractsFrom('');
    setContractsTo('');
    setShowAllContracts(false);
  };

  const toggleReturnedSelection = (assignmentId: string) => {
    setRawSelectedReturnedIds((prev) =>
      prev.includes(assignmentId)
        ? prev.filter((id) => id !== assignmentId)
        : [...prev, assignmentId]
    );
  };

  const handleDeleteSingleReturned = (asg: Assignment) => {
    if (!onDeleteReturnedAssignments || busyKey !== null) return;
    setConfirmDialog({
      title: 'Excluir contrato devolvido',
      description: `Excluir permanentemente o contrato devolvido de ${asg.borrowerName}?`,
      consequence:
        'Baixe o pacote ZIP ou PDF antes se precisar arquivar. O status atual do Chromebook no inventário não será alterado.',
      confirmLabel: 'Confirmar exclusão',
      tone: 'danger',
      onConfirm: async () => {
        setCleanupStatus(null);
        await runAsync(`delete-returned-${asg.id}`, async () => {
          const res = await onDeleteReturnedAssignments([asg.id]);
          if (res.ok) {
            setRawSelectedReturnedIds((prev) => prev.filter((id) => id !== asg.id));
            setCleanupStatus({
              type: 'success',
              text: `${res.deleted} contrato(s) devolvido(s) excluído(s).`,
            });
          } else {
            setCleanupStatus({
              type: 'error',
              text: res.error ?? 'Não foi possível excluir o contrato devolvido.',
            });
          }
        });
      },
    });
  };

  const handleDeleteSelectedReturned = () => {
    if (
      !onDeleteReturnedAssignments ||
      selectedReturnedIds.length === 0 ||
      busyKey !== null
    ) {
      return;
    }
    const idsToDelete = [...selectedReturnedIds];
    setConfirmDialog({
      title: 'Excluir contratos devolvidos',
      description: `Excluir permanentemente ${idsToDelete.length} contrato(s) devolvido(s) selecionado(s)?`,
      consequence:
        'Contratos ativos e o status atual dos equipamentos serão preservados.',
      confirmLabel: `Excluir ${idsToDelete.length} contrato(s)`,
      tone: 'danger',
      onConfirm: async () => {
        setCleanupStatus(null);
        await runAsync('delete-returned-batch', async () => {
          const res = await onDeleteReturnedAssignments(idsToDelete);
          if (res.ok) {
            setRawSelectedReturnedIds([]);
            setCleanupStatus({
              type: 'success',
              text: `${res.deleted} contrato(s) devolvido(s) excluído(s).`,
            });
          } else {
            setCleanupStatus({
              type: 'error',
              text: res.error ?? 'Não foi possível excluir os contratos selecionados.',
            });
          }
        });
      },
    });
  };

  const handleSwitchIndividualTab = (tab: 'active' | 'returned') => {
    if (tab === individualTab) return;
    setIndividualTab(tab);
    setSelectedAssignmentId('');
  };

  return (
    <div className="space-y-10">
      {/* Cabeçalho direto + faixa contínua */}
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            Relatórios
          </h1>
          <p className="mt-0.5 text-sm tabular-nums text-slate-600 dark:text-slate-400">
            {kpis.totalEquipments} itens cadastrados, {kpis.fixedActive} fixos ativos,{' '}
            {kpis.reserveActive} reservas e {kpis.returnsCompleted} devolução(ões)
          </p>
        </div>

        <div className="grid grid-cols-3 divide-x divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-6">
          <div className="px-3.5 py-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">Equipamentos</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
              {kpis.totalEquipments}
            </p>
          </div>
          <div className="px-3.5 py-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">Fixos ativos</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
              {kpis.fixedActive}
            </p>
          </div>
          <div className="px-3.5 py-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">Reservas</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-400">
              {kpis.reserveActive}
            </p>
          </div>
          <div className="border-t border-slate-200/80 px-3.5 py-3 dark:border-slate-800 sm:border-t-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Devoluções</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {kpis.returnsCompleted}
            </p>
          </div>
          <div className="border-t border-slate-200/80 px-3.5 py-3 dark:border-slate-800 sm:border-t-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Sem assinatura</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {kpis.unsignedActive}
            </p>
          </div>
          <div className="border-t border-slate-200/80 px-3.5 py-3 dark:border-slate-800 sm:border-t-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">Com avaria</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-rose-700 dark:text-rose-400">
              {kpis.issuesCount}
            </p>
          </div>
        </div>
      </div>

      {exportError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 dark:text-rose-200 dark:hover:bg-rose-900"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Seção 1: Contratos e devoluções */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
            Contratos e devoluções
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Termos de comodato e devolução dos kits fixos. Contratos ativos ficam protegidos contra exclusão.
          </p>
        </div>

        {/* Filtros inline */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtro de status dos contratos">
            {CONTRACT_FILTER_PILLS.map((pill) => {
              const active = contractStatusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setContractStatusFilter(pill.id);
                    setShowAllContracts(false);
                  }}
                  className={`inline-flex min-h-[38px] items-center rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ${
                    active
                      ? 'border-anglo-navy bg-anglo-navy text-white dark:border-blue-600 dark:bg-blue-600'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
            {hasActiveContractFilters && (
              <button
                type="button"
                onClick={handleClearContractFilters}
                className="inline-flex min-h-[38px] items-center rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                Limpar filtros
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <label
                htmlFor="reports-contracts-search"
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Buscar nos contratos
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  aria-hidden="true"
                />
                <input
                  id="reports-contracts-search"
                  type="search"
                  value={contractsSearch}
                  onChange={(e) => {
                    setContractsSearch(e.target.value);
                    setShowAllContracts(false);
                  }}
                  placeholder="Nome, RA, turma ou código"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="reports-contracts-class"
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Turma / Setor
              </label>
              <select
                id="reports-contracts-class"
                value={effectiveContractsClass}
                onChange={(e) => {
                  setContractsClass(e.target.value);
                  setShowAllContracts(false);
                }}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="ALL">Todas</option>
                {contractClassesList.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="reports-contracts-year"
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Ano
              </label>
              <select
                id="reports-contracts-year"
                value={effectiveContractsYear}
                onChange={(e) => {
                  setContractsYear(e.target.value);
                  setShowAllContracts(false);
                }}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="ALL">Todos</option>
                {contractYearsList.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="reports-contracts-from"
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                De
              </label>
              <input
                id="reports-contracts-from"
                type="date"
                value={contractsFrom}
                onChange={(e) => {
                  setContractsFrom(e.target.value);
                  setShowAllContracts(false);
                }}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="reports-contracts-to"
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Até
              </label>
              <input
                id="reports-contracts-to"
                type="date"
                value={contractsTo}
                onChange={(e) => {
                  setContractsTo(e.target.value);
                  setShowAllContracts(false);
                }}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* Barra de exportação em lote */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tabular-nums text-slate-700 dark:text-slate-300">
              {filteredContracts.length} registro(s) no filtro ({activeContractsCount} ativo(s) •{' '}
              {returnedContractsCount} devolução(ões))
            </p>
            <div className="max-w-xs">
              <label htmlFor="reports-bundle-type" className="sr-only">
                Documentos do pacote em lote
              </label>
              <select
                id="reports-bundle-type"
                aria-label="Documentos do pacote em lote"
                value={bundleType}
                onChange={(e) => setBundleType(e.target.value as ContractsBundleType)}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="both">Comodatos + Devoluções</option>
                <option value="delivery">Somente Termos de Comodato</option>
                <option value="return">Somente Termos de Devolução</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyKey !== null || applicableBundleDocsCount === 0}
              onClick={() =>
                void runAsync('bundle-pdf', () =>
                  exportContractsBundlePdf(filteredContracts, ctx, {
                    bundleType,
                    filterLabel: contractFilterLabel,
                  })
                )
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3.5 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              {busyKey === 'bundle-pdf'
                ? 'Gerando PDF…'
                : 'Baixar PDF Único (Coordenação)'}
            </button>

            <button
              type="button"
              disabled={busyKey !== null || applicableBundleDocsCount === 0}
              onClick={() =>
                void runAsync('bundle-zip', () =>
                  exportContractsBundleZip(filteredContracts, ctx, {
                    bundleType,
                    filterLabel: contractFilterLabel,
                  })
                )
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              {busyKey === 'bundle-zip' ? 'Gerando ZIP…' : 'Baixar ZIP (PDFs Separados)'}
            </button>

            <button
              type="button"
              disabled={busyKey !== null || filteredContracts.length === 0}
              onClick={() =>
                void runAsync('bundle-xlsx', () =>
                  exportContractsSummaryExcel(filteredContracts, ctx)
                )
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              {busyKey === 'bundle-xlsx'
                ? 'Gerando planilha…'
                : 'Planilha de Contratos (.xlsx)'}
            </button>
          </div>
        </div>

        {canDelete &&
          onDeleteReturnedAssignments &&
          returnedInFilteredContracts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2.5 text-xs dark:border-rose-900/70 dark:bg-rose-950/35">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    setRawSelectedReturnedIds(returnedInFilteredContracts.map((a) => a.id))
                  }
                  className="rounded-md border border-rose-200 bg-white px-2.5 py-1.5 font-medium tabular-nums text-rose-800 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950"
                >
                  Selecionar devolvidos do filtro ({returnedInFilteredContracts.length})
                </button>
                {selectedReturnedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => setRawSelectedReturnedIds([])}
                    className="px-2 py-1.5 font-medium text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300"
                  >
                    Limpar seleção
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={selectedReturnedIds.length === 0 || busyKey !== null}
                onClick={() => handleDeleteSelectedReturned()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 font-medium tabular-nums text-white hover:bg-rose-800 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Excluir Devolvidos Selecionados ({selectedReturnedIds.length})
              </button>
            </div>
          )}

        {canDelete && onDeleteReturnedAssignments && cleanupStatus && (
          <div
            role={cleanupStatus.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
              cleanupStatus.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
            }`}
          >
            {cleanupStatus.text}
          </div>
        )}

        {/* Lista de contratos em 1 superfície limpa */}
        {filteredContracts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white py-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Nenhum contrato encontrado para este filtro.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {visibleContracts.map((asg) => {
              const eq = equipmentById.get(asg.equipmentId);
              const chromeCode = resolveCode(asg.equipmentId, equipmentById);
              const chargerCode = asg.chargerId
                ? resolveCode(asg.chargerId, equipmentById)
                : '';
              const isReturned = !asg.active && Boolean(asg.returnedAt);
              const hasDeliverySig = Boolean(asg.signatureDataUrl || asg.signaturePath);
              const hasIssue =
                isReturned && Boolean(asg.returnCondition && asg.returnCondition !== 'good');
              const isReturnedSelected =
                isReturned && selectedReturnedIds.includes(asg.id);

              return (
                <article
                  key={asg.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-slate-50/70 dark:hover:bg-slate-800/60 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {canDelete && onDeleteReturnedAssignments && isReturned && (
                      <label className="inline-flex min-h-[40px] min-w-[32px] shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          checked={isReturnedSelected}
                          onChange={() => toggleReturnedSelection(asg.id)}
                          aria-label={`Selecionar contrato devolvido de ${asg.borrowerName}`}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-rose-700"
                        />
                      </label>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {asg.borrowerName}
                        </h3>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            asg.active
                              ? 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {asg.active ? 'Fixo ativo' : 'Devolvido'}
                        </span>
                        {isReturned && (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                              hasIssue
                                ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {getReturnConditionLabel(asg.returnCondition)}
                          </span>
                        )}
                        {isReturned && asg.returnBoxReturned === true && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Caixa original
                          </span>
                        )}
                      </div>

                      <p className="text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {chromeCode || 'Sem código'}
                        </span>
                        {eq?.model ? ` (${eq.model})` : ''}
                        {chargerCode ? `, carregador ${chargerCode}` : ''}
                        {asg.classOrSector ? ` — ${asg.classOrSector}` : ''}
                        {asg.ra ? `, RA ${asg.ra}` : ''}
                      </p>

                      <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        Entrega: {safeDateTimeLabel(asg.deliveredAt)}
                        {isReturned && asg.returnedAt
                          ? ` — Devolução: ${safeDateTimeLabel(asg.returnedAt)}`
                          : ''}
                        {' — '}
                        <span
                          className={
                            hasDeliverySig
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {hasDeliverySig ? 'Assinado' : 'Sem assinatura'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAsync(`comodato-${asg.id}`, () =>
                          exportFixedDeliveryContractPdf(asg, ctx)
                        )
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Comodato PDF
                    </button>

                    {isReturned && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAsync(`devolucao-${asg.id}`, () =>
                            exportFixedReturnContractPdf(asg, ctx)
                          )
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                      >
                        Devolução PDF
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAsync(`ficha-${asg.id}`, () => exportIndividualPdf(ctx, asg))
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Ficha PDF
                    </button>

                    {canDelete && onDeleteReturnedAssignments && isReturned && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => handleDeleteSingleReturned(asg)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800/70 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/60"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Excluir Devolvido
                      </button>
                    )}
                  </div>
                </article>
              );
            })}

            {filteredContracts.length > 25 && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllContracts((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {showAllContracts
                    ? 'Mostrar apenas 25'
                    : `Mostrar todos (${filteredContracts.length})`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Seção 2: Ficha individual */}
      <section className="space-y-4 border-t border-slate-200 pt-8 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              Ficha Individual com Pesquisa por Nome
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Escolha um cadastro ativo ou devolvido para gerar a ficha ou o termo.
            </p>
          </div>

          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900"
            role="group"
            aria-label="Separar cadastros ativos e devolvidos"
          >
            <button
              type="button"
              aria-pressed={individualTab === 'active'}
              onClick={() => handleSwitchIndividualTab('active')}
              className={`min-h-[38px] rounded-md px-3 text-xs font-medium tabular-nums transition-colors duration-150 ${
                individualTab === 'active'
                  ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Ativos ({activePeople.length})
            </button>
            <button
              type="button"
              aria-pressed={individualTab === 'returned'}
              onClick={() => handleSwitchIndividualTab('returned')}
              className={`min-h-[38px] rounded-md px-3 text-xs font-medium tabular-nums transition-colors duration-150 ${
                individualTab === 'returned'
                  ? 'bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Devolvidos ({returnedPeople.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="reports-individual-search" className="sr-only">
                  Pesquisar por nome, RA, turma ou código
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    id="reports-individual-search"
                    type="search"
                    aria-label="Pesquisar por nome, RA, turma ou código"
                    value={individualSearch}
                    onChange={(e) => setIndividualSearch(e.target.value)}
                    placeholder="Pesquisar por nome, RA, turma ou código"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
              </div>
              <span className="shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Mostrando {filteredPeople.length} de {tabPeople.length}
              </span>
            </div>

            {filteredPeople.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Nenhum cadastro encontrado.
              </div>
            ) : (
              <div className="max-h-64 divide-y divide-slate-200/80 overflow-y-auto rounded-xl border border-slate-200/90 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {filteredPeople.map((a) => {
                  const isSelected = selectedAssignmentId === a.id;
                  const code = resolveCode(a.equipmentId, equipmentById);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedAssignmentId(a.id)}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors duration-150 ${
                        isSelected
                          ? 'bg-anglo-navy text-white dark:bg-blue-600'
                          : 'text-slate-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">{a.borrowerName}</p>
                        <p
                          className={`truncate text-[11px] ${
                            isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Chromebook {code} — {a.classOrSector || 'Sem turma'}
                          {a.ra ? `, RA ${a.ra}` : ''}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] tabular-nums ${
                          isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {safeDateTimeLabel(
                          individualTab === 'returned' ? a.returnedAt : a.deliveredAt
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
            {selectedPerson ? (
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-950 dark:text-slate-50">
                  {selectedPerson.borrowerName}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {getProfileLabel(selectedPerson.profile)} —{' '}
                  {selectedPerson.classOrSector || 'Sem turma'}
                  {selectedPerson.ra ? `, RA ${selectedPerson.ra}` : ''}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Chromebook{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {resolveCode(selectedPerson.equipmentId, equipmentById)}
                  </strong>{' '}
                  ({selectedPerson.mode === 'fixed' ? 'Kit fixo' : 'Reserva'})
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selecione uma pessoa na lista ao lado para gerar os documentos.
              </p>
            )}

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={!selectedPerson || busyKey !== null}
                onClick={() => {
                  if (!selectedPerson) return;
                  void runAsync('ind-pdf', () => exportIndividualPdf(ctx, selectedPerson));
                }}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-anglo-navy px-4 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                {busyKey === 'ind-pdf'
                  ? 'Gerando ficha…'
                  : 'Gerar Ficha Individual (PDF)'}
              </button>

              {selectedPerson?.mode === 'fixed' && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    void runAsync('ind-comodato', () =>
                      exportFixedDeliveryContractPdf(selectedPerson, ctx)
                    )
                  }
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  Termo de Comodato (PDF)
                </button>
              )}

              {selectedPerson?.mode === 'fixed' &&
                !selectedPerson.active &&
                Boolean(selectedPerson.returnedAt) && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      void runAsync('ind-devolucao', () =>
                        exportFixedReturnContractPdf(selectedPerson, ctx)
                      )
                    }
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                  >
                    Termo de Devolução (PDF)
                  </button>
                )}

              {canDelete && individualTab === 'active' && (
                <button
                  type="button"
                  disabled={!selectedPerson || busyKey !== null}
                  onClick={() => {
                    if (!selectedPerson) return;
                    onDeleteAssignmentPrompt(selectedPerson);
                  }}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-800/70 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/60"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Excluir Cadastro Selecionado
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Seção 3: Exportações gerais */}
      <section className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-8 dark:border-slate-800 lg:grid-cols-2">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              Inventário geral
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Planilha ou PDF com todos os equipamentos, WMAC, carregador e responsável.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-general-status"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Filtrar por Status
              </label>
              <select
                id="reports-general-status"
                value={generalStatusFilter}
                onChange={(e) =>
                  setGeneralStatusFilter(e.target.value as 'all' | EquipmentStatus)
                }
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">Todos os status</option>
                <option value="available">Disponíveis</option>
                <option value="fixed_in_use">Fixo em uso</option>
                <option value="reserve_in_use">Reserva em uso</option>
                <option value="maintenance">Em manutenção</option>
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('gen-xlsx', () =>
                  exportGeneralExcel(ctx, generalStatusFilter)
                )
              }
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet
                className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              {busyKey === 'gen-xlsx' ? 'Gerando Excel...' : 'Exportar Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('gen-pdf', () => exportGeneralPdf(ctx, generalStatusFilter))
              }
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-anglo-navy px-3.5 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'gen-pdf' ? 'Gerando PDF…' : 'Exportar PDF'}
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-semibold text-slate-950 dark:text-slate-50">
              Por turma ou setor
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Agrupa os vínculos ativos por sala ou setor com códigos, carregador e assinatura.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-class-filter"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Filtrar Turma / Setor
              </label>
              <select
                id="reports-class-filter"
                name="selectedClass"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="ALL">Todas as turmas</option>
                {classesList.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('cls-xlsx', () => exportByClassExcel(ctx, selectedClass))
              }
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileSpreadsheet
                className="h-4 w-4 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
              {busyKey === 'cls-xlsx'
                ? 'Gerando Excel…'
                : 'Exportar Excel (Abas por Turma)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('cls-pdf', () => exportByClassPdf(ctx, selectedClass))
              }
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-anglo-navy px-3.5 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'cls-pdf' ? 'Gerando PDF…' : 'Exportar PDF por Turma'}
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
    </div>
  );
};
