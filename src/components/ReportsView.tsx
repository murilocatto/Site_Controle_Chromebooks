import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { getReturnConditionLabel } from '../features/deliveries/contractTemplates';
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

function resolveCode(equipmentId: string | null | undefined, equipments: Equipment[]): string {
  if (!equipmentId) return '';
  const eq = equipments.find((e) => e.id === equipmentId);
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

  const ctx = useMemo(
    () => ({ equipments, assignments, history }),
    [equipments, assignments, history]
  );

  // KPI metrics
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

  // Section 1: Fixed contracts & returns data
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
        const chromeCode = resolveCode(a.equipmentId, equipments).toLowerCase();
        const chargerCode = resolveCode(a.chargerId, equipments).toLowerCase();
        const eq = equipments.find((e) => e.id === a.equipmentId);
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
    equipments,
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

  // Section 2: Individual report (separated Active vs Returned)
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
      const code = resolveCode(a.equipmentId, equipments).toLowerCase();
      return (
        a.borrowerName.toLowerCase().includes(query) ||
        a.ra.toLowerCase().includes(query) ||
        a.classOrSector.toLowerCase().includes(query) ||
        code.includes(query)
      );
    });
  }, [tabPeople, individualSearch, equipments]);

  const selectedPerson = useMemo(
    () => tabPeople.find((a) => a.id === selectedAssignmentId) ?? null,
    [tabPeople, selectedAssignmentId]
  );

  // Section 3: Classes for active class report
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

  const handleDeleteSingleReturned = async (asg: Assignment) => {
    if (!onDeleteReturnedAssignments || busyKey !== null) return;
    if (
      !window.confirm(
        `Excluir o contrato devolvido de ${asg.borrowerName}?\n\nRecomendamos baixar o pacote ZIP ou PDF da coordenação antes de excluir.\nO status atual do Chromebook no inventário NÃO será alterado.`
      )
    ) {
      return;
    }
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
  };

  const handleDeleteSelectedReturned = async () => {
    if (
      !onDeleteReturnedAssignments ||
      selectedReturnedIds.length === 0 ||
      busyKey !== null
    ) {
      return;
    }
    if (
      !window.confirm(
        `Excluir permanentemente ${selectedReturnedIds.length} contrato(s) devolvido(s) selecionado(s)?\n\nRecomendamos baixar o pacote ZIP ou PDF da coordenação antes.\nContratos ativos e o status atual dos equipamentos serão preservados.`
      )
    ) {
      return;
    }
    setCleanupStatus(null);
    await runAsync('delete-returned-batch', async () => {
      const res = await onDeleteReturnedAssignments(selectedReturnedIds);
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
  };

  const handleSwitchIndividualTab = (tab: 'active' | 'returned') => {
    if (tab === individualTab) return;
    setIndividualTab(tab);
    setSelectedAssignmentId('');
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho e KPI Strip */}
      <div className="space-y-4 border-b border-slate-200 pb-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
              Central de Relatórios e Contratos
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Dossiês oficiais de Comodato e Devolução, planilhas sanitizadas e fichas individuais do Colégio Anglo Emílio Ribas.
            </p>
          </div>
          <p className="text-xs font-semibold tabular-nums text-slate-600">
            {equipments.length} item(ns) no inventário • {activePeople.length} vínculo(s) ativo(s)
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Equipamentos
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">
              {kpis.totalEquipments}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Kits Fixos Ativos
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-anglo-navy">
              {kpis.fixedActive}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Reservas Ativas
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-amber-800">
              {kpis.reserveActive}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Devoluções Concluídas
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-800">
              {kpis.returnsCompleted}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Sem Assinatura
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-800">
              {kpis.unsignedActive}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Avarias / Pendências
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-rose-800">
              {kpis.issuesCount}
            </p>
          </div>
        </div>
      </div>

      {exportError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="inline-flex min-h-[44px] items-center rounded-xl px-3 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Seção 1: Central de Contratos e Devoluções (Coordenação) */}
      <section className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-anglo-navy text-white">
              <FileCheck2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900">
                Central de Contratos e Devoluções (Coordenação)
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                Filtre os termos oficiais de Comodato e Devolução de Kits Fixos e exporte pacotes em PDF único, ZIP ou planilha para a coordenação.
              </p>
            </div>
          </div>
        </div>

        {/* Filtros rápidos + busca + turma + datas */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtro de status dos contratos">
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
                  className={`inline-flex min-h-[44px] items-center rounded-xl border px-3.5 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                    active
                      ? 'border-anglo-navy bg-anglo-navy text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="min-w-0 md:col-span-4">
              <label
                htmlFor="reports-contracts-search"
                className="mb-1 block text-xs font-bold text-slate-800"
              >
                Buscar nos contratos
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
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
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>
            </div>

            <div className="min-w-0 md:col-span-2">
              <label
                htmlFor="reports-contracts-class"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="ALL">Todas as turmas / setores</option>
                {contractClassesList.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 md:col-span-2">
              <label
                htmlFor="reports-contracts-year"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="ALL">Todos os anos</option>
                {contractYearsList.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 md:col-span-6 lg:col-span-2">
              <label
                htmlFor="reports-contracts-from"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
            </div>

            <div className="min-w-0 md:col-span-6 lg:col-span-2">
              <label
                htmlFor="reports-contracts-to"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Contratos ativos atravessam anos letivos (ex.: 9º ano ao 2º ano EM) e ficam
            protegidos. A exclusão é liberada somente para contratos já devolvidos.
          </p>

          {hasActiveContractFilters && (
            <div>
              <button
                type="button"
                onClick={handleClearContractFilters}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </div>

        {/* Caixa de Exportação em Lote (Coordenação) */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <p className="text-xs font-extrabold tabular-nums text-slate-900">
                {filteredContracts.length} registro(s) no filtro ({activeContractsCount} ativo(s) • {returnedContractsCount} devolução(ões))
              </p>
              <div className="max-w-xs">
                <label
                  htmlFor="reports-bundle-type"
                  className="mb-1 block text-xs font-bold text-slate-700"
                >
                  Documentos do pacote em lote
                </label>
                <select
                  id="reports-bundle-type"
                  value={bundleType}
                  onChange={(e) => setBundleType(e.target.value as ContractsBundleType)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  <option value="both">Comodatos + Devoluções</option>
                  <option value="delivery">Somente Termos de Comodato</option>
                  <option value="return">Somente Termos de Devolução</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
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
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyKey === 'bundle-pdf'
                  ? 'Gerando PDF Único...'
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
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-red px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyKey === 'bundle-zip'
                  ? 'Gerando ZIP...'
                  : 'Baixar ZIP (PDFs Separados)'}
              </button>

              <button
                type="button"
                disabled={busyKey !== null || filteredContracts.length === 0}
                onClick={() =>
                  void runAsync('bundle-xlsx', () =>
                    exportContractsSummaryExcel(filteredContracts, ctx)
                  )
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyKey === 'bundle-xlsx'
                  ? 'Gerando Planilha...'
                  : 'Planilha de Contratos (.xlsx)'}
              </button>
            </div>
          </div>
        </div>

        {canDelete &&
          onDeleteReturnedAssignments &&
          returnedInFilteredContracts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-extrabold text-rose-950">
                  Limpeza de Contratos Devolvidos (Admin)
                </span>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    setRawSelectedReturnedIds(
                      returnedInFilteredContracts.map((a) => a.id)
                    )
                  }
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-rose-300 bg-white px-3 py-2 font-bold text-rose-900 transition hover:bg-rose-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                >
                  Selecionar devolvidos do filtro ({returnedInFilteredContracts.length})
                </button>
                {selectedReturnedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => setRawSelectedReturnedIds([])}
                    className="inline-flex min-h-[44px] items-center rounded-xl px-3 py-2 font-bold text-rose-800 transition hover:underline disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    Limpar seleção
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={selectedReturnedIds.length === 0 || busyKey !== null}
                onClick={() => void handleDeleteSelectedReturned()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-anglo-red px-4 py-2 font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Excluir Devolvidos Selecionados ({selectedReturnedIds.length})
              </button>
            </div>
          )}

        {canDelete && onDeleteReturnedAssignments && cleanupStatus && (
          <div
            role={cleanupStatus.type === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
              cleanupStatus.type === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            {cleanupStatus.text}
          </div>
        )}

        {/* Lista de contratos e devoluções */}
        {filteredContracts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
            <p className="text-sm font-bold text-slate-800">
              Nenhum contrato ou devolução encontrado para o filtro atual.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Ajuste os filtros acima ou limpe a pesquisa para visualizar os termos de Kit Fixo.
            </p>
            {hasActiveContractFilters && (
              <button
                type="button"
                onClick={handleClearContractFilters}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {visibleContracts.map((asg) => {
              const eq = equipments.find((e) => e.id === asg.equipmentId);
              const chromeCode = resolveCode(asg.equipmentId, equipments);
              const chargerCode = asg.chargerId
                ? resolveCode(asg.chargerId, equipments)
                : '';
              const isReturned = !asg.active && Boolean(asg.returnedAt);
              const hasDeliverySig = Boolean(asg.signatureDataUrl || asg.signaturePath);
              const hasReturnSig = Boolean(
                asg.returnSignatureDataUrl || asg.returnSignaturePath
              );
              const hasIssue =
                isReturned && Boolean(asg.returnCondition && asg.returnCondition !== 'good');
              const isReturnedSelected =
                isReturned && selectedReturnedIds.includes(asg.id);

              return (
                <article
                  key={asg.id}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {canDelete && onDeleteReturnedAssignments && isReturned && (
                      <label className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                        <input
                          type="checkbox"
                          checked={isReturnedSelected}
                          onChange={() => toggleReturnedSelection(asg.id)}
                          aria-label={`Selecionar contrato devolvido de ${asg.borrowerName}`}
                          className="h-5 w-5 shrink-0 cursor-pointer rounded border-slate-300 text-anglo-red focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                        />
                      </label>
                    )}

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-extrabold text-slate-900">
                          {asg.borrowerName}
                        </h4>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                          asg.active
                            ? 'border-blue-200 bg-blue-50 text-blue-900'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        }`}
                      >
                        {asg.active ? 'Fixo Ativo' : 'Devolvido'}
                      </span>
                      {isReturned && (
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                            hasIssue
                              ? 'border-rose-200 bg-rose-50 text-rose-900'
                              : 'border-slate-200 bg-slate-100 text-slate-800'
                          }`}
                        >
                          {getReturnConditionLabel(asg.returnCondition)}
                        </span>
                      )}
                      {isReturned && asg.returnBoxReturned === true && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Caixa original
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                      <span>
                        <strong>RA:</strong> {asg.ra || 'Não informado'}
                      </span>
                      <span>
                        <strong>Turma/Setor:</strong> {asg.classOrSector || 'Sem turma'}
                      </span>
                      <span>
                        <strong>Chromebook:</strong>{' '}
                        <span className="font-mono font-bold text-slate-900">
                          {chromeCode || 'Não informado'}
                        </span>
                      </span>
                      {eq?.model && (
                        <span>
                          <strong>Modelo:</strong> {eq.model}
                        </span>
                      )}
                      {eq?.wmac && (
                        <span>
                          <strong>WMAC:</strong> <span className="font-mono">{eq.wmac}</span>
                        </span>
                      )}
                      <span>
                        <strong>Carregador:</strong> {chargerCode || 'Nenhum'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <span>Entrega: {safeDateTimeLabel(asg.deliveredAt)}</span>
                      {isReturned && asg.returnedAt && (
                        <span>• Devolução: {safeDateTimeLabel(asg.returnedAt)}</span>
                      )}
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          hasDeliverySig
                            ? 'bg-emerald-50 text-emerald-900'
                            : 'bg-amber-50 text-amber-900'
                        }`}
                      >
                        {hasDeliverySig ? 'Assinado na entrega' : 'Sem assinatura na entrega'}
                      </span>
                      {isReturned && (
                        <span
                          className={`rounded-md px-2 py-0.5 font-bold ${
                            hasReturnSig
                              ? 'bg-emerald-50 text-emerald-900'
                              : 'bg-amber-50 text-amber-900'
                          }`}
                        >
                          {hasReturnSig
                            ? 'Assinado na devolução'
                            : 'Sem assinatura na devolução'}
                        </span>
                      )}
                    </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAsync(`comodato-${asg.id}`, () =>
                          exportFixedDeliveryContractPdf(asg, ctx)
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-anglo-navy transition hover:bg-slate-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Comodato (PDF)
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
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Devolução (PDF)
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() =>
                        void runAsync(`ficha-${asg.id}`, () => exportIndividualPdf(ctx, asg))
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Ficha (PDF)
                    </button>

                    {canDelete && onDeleteReturnedAssignments && isReturned && (
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleDeleteSingleReturned(asg)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Excluir Devolvido
                      </button>
                    )}
                  </div>
                </article>
              );
            })}

            {filteredContracts.length > 25 && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllContracts((prev) => !prev)}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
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

      {/* Seção 2: Ficha Individual com Pesquisa por Nome (Ativos e Devolvidos Separados) */}
      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-anglo-red">
              <UserCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Ficha Individual com Pesquisa por Nome
              </h3>
              <p className="text-xs text-slate-600">
                Pesquise cadastros ativos ou devolvidos separadamente para gerar a ficha completa ou os termos individuais.
              </p>
            </div>
          </div>

          <div
            className="grid w-full grid-cols-2 rounded-xl border border-slate-300 bg-white p-1 sm:inline-flex sm:w-auto"
            role="group"
            aria-label="Separar cadastros ativos e devolvidos"
          >
            <button
              type="button"
              aria-pressed={individualTab === 'active'}
              onClick={() => handleSwitchIndividualTab('active')}
              className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                individualTab === 'active'
                  ? 'bg-anglo-navy text-white shadow-sm'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              Ativos ({activePeople.length})
            </button>
            <button
              type="button"
              aria-pressed={individualTab === 'returned'}
              onClick={() => handleSwitchIndividualTab('returned')}
              className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                individualTab === 'returned'
                  ? 'bg-anglo-navy text-white shadow-sm'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              Devolvidos ({returnedPeople.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="reports-individual-search"
                  className="mb-1 block text-xs font-bold text-slate-800"
                >
                  Pesquisar por nome, RA, turma ou código
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    aria-hidden="true"
                  />
                  <input
                    id="reports-individual-search"
                    type="search"
                    value={individualSearch}
                    onChange={(e) => setIndividualSearch(e.target.value)}
                    placeholder="Pesquisar por nome, RA, turma ou código"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                </div>
              </div>
              <p className="text-xs font-bold tabular-nums text-slate-700 sm:pb-2">
                Mostrando {filteredPeople.length} de {tabPeople.length}
              </p>
            </div>

            {filteredPeople.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
                <p className="text-xs font-bold text-slate-800">
                  {individualSearch.trim()
                    ? 'Nenhum cadastro encontrado para esta pesquisa.'
                    : individualTab === 'active'
                      ? 'Nenhum vínculo ativo registrado.'
                      : 'Nenhuma devolução concluída registrada.'}
                </p>
                {individualSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => setIndividualSearch('')}
                    className="mt-2 inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    Limpar busca
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-2">
                {filteredPeople.map((a) => {
                  const isSelected = selectedAssignmentId === a.id;
                  const code = resolveCode(a.equipmentId, equipments);
                  const dateLabel =
                    individualTab === 'returned'
                      ? `Devolvido: ${safeDateTimeLabel(a.returnedAt)}`
                      : `Entregue: ${safeDateTimeLabel(a.deliveredAt)}`;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedAssignmentId(a.id)}
                      className={`flex min-h-[44px] w-full flex-col items-start justify-between gap-1 rounded-xl border px-3.5 py-2.5 text-left transition sm:flex-row sm:items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
                        isSelected
                          ? 'border-anglo-navy bg-anglo-navy text-white'
                          : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold">{a.borrowerName}</p>
                        <p
                          className={`text-[11px] ${
                            isSelected ? 'text-blue-100' : 'text-slate-600'
                          }`}
                        >
                          Chromebook {code} • RA: {a.ra || 'Não informado'} •{' '}
                          {a.classOrSector || 'Sem turma'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-semibold ${
                          isSelected ? 'text-blue-100' : 'text-slate-600'
                        }`}
                      >
                        {dateLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
            {selectedPerson ? (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Cadastro Selecionado ({individualTab === 'active' ? 'Ativo' : 'Devolvido'})
                </p>
                <p className="text-sm font-extrabold text-slate-900">
                  {selectedPerson.borrowerName}
                </p>
                <p className="text-xs text-slate-700">
                  {getProfileLabel(selectedPerson.profile)} • RA:{' '}
                  {selectedPerson.ra || 'Não informado'} •{' '}
                  {selectedPerson.classOrSector || 'Sem turma'}
                </p>
                <p className="text-xs text-slate-700">
                  Chromebook:{' '}
                  <strong className="font-mono">
                    {resolveCode(selectedPerson.equipmentId, equipments)}
                  </strong>{' '}
                  ({selectedPerson.mode === 'fixed' ? 'Kit Fixo' : 'Reserva'})
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-800">
                  Nenhum cadastro selecionado
                </p>
                <p className="text-xs text-slate-600">
                  Clique em um nome na lista ao lado para liberar a exportação da Ficha Individual e dos termos oficiais.
                </p>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={!selectedPerson || busyKey !== null}
                onClick={() => {
                  if (!selectedPerson) return;
                  void runAsync('ind-pdf', () => exportIndividualPdf(ctx, selectedPerson));
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-red px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
              >
                <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                {busyKey === 'ind-pdf'
                  ? 'Gerando Ficha PDF...'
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
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-anglo-navy transition hover:bg-slate-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                >
                  <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-xs font-bold text-rose-800 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Excluir Cadastro Selecionado
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Seção 3: Relatório Geral do Inventário & Relatório por Turma / Setor */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 lg:col-span-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-anglo-navy text-white">
                <Layers className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900">
                Relatório Geral do Inventário
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              Exporta os equipamentos com Código, Tipo, Modelo, WMAC, Modalidade, Carregador, Status do Termo, Responsável, Turma/Setor e Assinatura.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-general-status"
                className="mb-1.5 block text-xs font-bold text-slate-800"
              >
                Filtrar por Status
              </label>
              <select
                id="reports-general-status"
                value={generalStatusFilter}
                onChange={(e) =>
                  setGeneralStatusFilter(e.target.value as 'all' | EquipmentStatus)
                }
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="all">Todos os status</option>
                <option value="available">Disponíveis</option>
                <option value="fixed_in_use">Fixo em Uso</option>
                <option value="reserve_in_use">Reserva em Uso</option>
                <option value="maintenance">Em Manutenção</option>
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('gen-xlsx', () =>
                  exportGeneralExcel(ctx, generalStatusFilter)
                )
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              {busyKey === 'gen-xlsx' ? 'Gerando Excel...' : 'Exportar Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('gen-pdf', () => exportGeneralPdf(ctx, generalStatusFilter))
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              {busyKey === 'gen-pdf' ? 'Gerando PDF...' : 'Exportar PDF'}
            </button>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 lg:col-span-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
                <GraduationCap className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900">
                Relatório por Turma / Setor
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              Agrupa os vínculos ativos por sala ou setor com Nº, Nome, RA, Códigos Fixo/Reserva, Status, Carregador, Observações e Assinatura.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-class-filter"
                className="mb-1.5 block text-xs font-bold text-slate-800"
              >
                Filtrar Turma / Setor
              </label>
              <select
                id="reports-class-filter"
                name="selectedClass"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="ALL">Todas as Turmas (uma aba/página por turma)</option>
                {classesList.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('cls-xlsx', () => exportByClassExcel(ctx, selectedClass))
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              {busyKey === 'cls-xlsx'
                ? 'Gerando Excel...'
                : 'Exportar Excel (Abas por Turma)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAsync('cls-pdf', () => exportByClassPdf(ctx, selectedClass))
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              {busyKey === 'cls-pdf' ? 'Gerando PDF...' : 'Exportar PDF por Turma'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
