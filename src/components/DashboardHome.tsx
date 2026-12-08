import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Laptop,
  PlugZap,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { normalizeEquipmentCode } from '../shared/schemas/inventory';
import { Assignment, Equipment, EquipmentStatus, HistoryEntry } from '../types';
import {
  compareEquipmentCodes,
  extractEquipmentCode,
  formatDateTimeBR,
  formatRelativeTimeBR,
  getEquipmentLabel,
  getIncompleteTags,
  getStatusBadgeClasses,
  getStatusLabel,
  parseScannedCode,
} from '../utils/formatters';
import { IncompleteTags } from './IncompleteTags';
import { QrScannerModal } from './QrScannerModal';

interface DashboardHomeProps {
  kpis: {
    availableChromes: number;
    fixedInUse: number;
    reserveInUse: number;
    maintenance: number;
    totalChromes: number;
    totalChargers: number;
  };
  equipments: Equipment[];
  assignments: Assignment[];
  history?: HistoryEntry[];
  onNavigate: (
    view: 'fixed' | 'reserve' | 'inventory' | 'reports',
    filterStatus?: EquipmentStatus | 'all',
    openForm?: boolean,
    prefillCode?: string,
    inventorySearch?: string
  ) => void;
  onReturnReserveAndRestoreFixed: (
    reserveEquipmentId: string,
    restoreFixed: boolean
  ) => Promise<void> | void;
  onFinishMaintenance?: (equipmentId: string, returnToFixedOwner: boolean) => Promise<void> | void;
  onRequestFixedReturn?: (asg: Assignment) => void;
  onEditAssignment?: (asg: Assignment) => void;
  onOpenEquipment: (eq: Equipment) => void;
  onDeleteAssignmentPrompt: (assignment: Assignment) => void;
  canDelete?: boolean;
}

type RackFilter = 'all' | EquipmentStatus;

const SLOT_STYLE_BY_STATUS: Record<
  EquipmentStatus,
  { tile: string; dot: string; code: string; sub: string; activeRing: string }
> = {
  available: {
    tile: 'border-[#E4DFD6] bg-[#FAF8F4] hover:border-teal-500/60 hover:bg-teal-50/40 dark:border-[#242B37] dark:bg-[#11151C] dark:hover:border-teal-500/60 dark:hover:bg-teal-950/30',
    dot: 'bg-teal-600 dark:bg-teal-400',
    code: 'text-[#161513] dark:text-[#F3F1EC]',
    sub: 'text-teal-800/80 dark:text-teal-300/80',
    activeRing: 'ring-2 ring-teal-600 border-teal-600 dark:ring-teal-400 dark:border-teal-400',
  },
  fixed_in_use: {
    tile: 'border-sky-200/80 bg-sky-50/55 hover:border-[#005490] dark:border-sky-900/60 dark:bg-sky-950/35 dark:hover:border-sky-400/70',
    dot: 'bg-[#005490] dark:bg-sky-400',
    code: 'text-[#0B1F3A] dark:text-sky-100',
    sub: 'text-[#005490]/85 dark:text-sky-300/85',
    activeRing: 'ring-2 ring-[#005490] border-[#005490] dark:ring-sky-400 dark:border-sky-400',
  },
  reserve_in_use: {
    tile: 'border-amber-200/90 bg-amber-50/65 hover:border-amber-600 dark:border-amber-900/60 dark:bg-amber-950/35 dark:hover:border-amber-400/70',
    dot: 'bg-amber-600 dark:bg-amber-400',
    code: 'text-amber-950 dark:text-amber-100',
    sub: 'text-amber-900/85 dark:text-amber-300/85',
    activeRing: 'ring-2 ring-amber-600 border-amber-600 dark:ring-amber-400 dark:border-amber-400',
  },
  maintenance: {
    tile: 'border-rose-200/90 bg-rose-50/70 hover:border-rose-600 dark:border-rose-900/60 dark:bg-rose-950/40 dark:hover:border-rose-400/70',
    dot: 'bg-rose-600 dark:bg-rose-400',
    code: 'text-rose-950 dark:text-rose-100',
    sub: 'text-rose-800/90 dark:text-rose-300/90',
    activeRing: 'ring-2 ring-rose-600 border-rose-600 dark:ring-rose-400 dark:border-rose-400',
  },
};

function firstName(full: string): string {
  const cleaned = full.trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/);
  if (parts[0].toLowerCase() === 'prof.' && parts[1]) return `Prof. ${parts[1]}`;
  return parts[0];
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  kpis,
  equipments,
  assignments,
  history = [],
  onNavigate,
  onReturnReserveAndRestoreFixed,
  onFinishMaintenance,
  onRequestFixedReturn,
  onEditAssignment,
  onOpenEquipment,
  onDeleteAssignmentPrompt,
  canDelete = false,
}) => {
  const [busyEquipmentId, setBusyEquipmentId] = useState<string | null>(null);
  const [quickCode, setQuickCode] = useState('');
  const [rackFilter, setRackFilter] = useState<RackFilter>('all');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((item) => [item.id, item])),
    [assignments]
  );

  const chromebooksSorted = useMemo(
    () =>
      equipments
        .filter((e) => e.type === 'chromebook')
        .sort((a, b) => compareEquipmentCodes(a.code, b.code)),
    [equipments]
  );

  const visibleSlots = useMemo(() => {
    const q = quickCode.trim().toLowerCase();
    return chromebooksSorted.filter((eq) => {
      if (rackFilter !== 'all' && eq.status !== rackFilter) return false;
      if (!q) return true;
      const asgId = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
      const asg = asgId ? assignmentById.get(asgId) : undefined;
      return (
        eq.code.toLowerCase().includes(q) ||
        eq.serialNumber.toLowerCase().includes(q) ||
        (eq.wmac ?? '').toLowerCase().includes(q) ||
        (asg?.borrowerName.toLowerCase().includes(q) ?? false) ||
        (asg?.classOrSector.toLowerCase().includes(q) ?? false)
      );
    });
  }, [chromebooksSorted, rackFilter, quickCode, assignmentById]);

  const availableChargers = useMemo(
    () => equipments.filter((e) => e.type === 'charger' && e.status === 'available').length,
    [equipments]
  );

  const activeLinkedSwaps = useMemo(
    () => assignments.filter((a) => a.active && a.mode === 'reserve' && a.linkedFixedEquipmentId),
    [assignments]
  );

  const overdueReserves = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const msPerDay = 86_400_000;

    return assignments
      .filter((a) => a.active && a.mode === 'reserve' && !a.linkedFixedEquipmentId)
      .map((a) => {
        const delivered = new Date(a.deliveredAt);
        if (Number.isNaN(delivered.getTime())) return null;
        const deliveredDay = new Date(
          delivered.getFullYear(),
          delivered.getMonth(),
          delivered.getDate()
        );
        const daysOverdue = Math.round((startOfToday.getTime() - deliveredDay.getTime()) / msPerDay);
        return daysOverdue >= 1 ? { assignment: a, daysOverdue } : null;
      })
      .filter((item): item is { assignment: Assignment; daysOverdue: number } => item !== null)
      .sort((a, b) => b.daysOverdue - a.daysOverdue);
  }, [assignments]);

  const incompleteAssignments = useMemo(
    () => assignments.filter((a) => a.active && getIncompleteTags(a).length > 0),
    [assignments]
  );

  const topClasses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assignments) {
      if (!a.active) continue;
      const key = a.classOrSector.trim() || 'Sem turma / setor';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
      .slice(0, 5);
  }, [assignments]);

  const recentHistory = useMemo(() => history.slice(0, 7), [history]);

  // Busca instantânea de balcão ou slot clicado no Mapa do Carrinho
  const quickMatch = useMemo(() => {
    const raw = quickCode.trim();
    if (!raw) return null;
    const norm = normalizeEquipmentCode(raw).toLowerCase();
    const q = raw.toLowerCase();

    const exact = equipments.find(
      (e) =>
        e.code.toLowerCase() === norm ||
        e.code.toLowerCase() === q ||
        e.serialNumber.toLowerCase() === q ||
        (e.wmac ?? '').toLowerCase() === q
    );
    if (exact) return exact;

    return (
      equipments.find(
        (e) =>
          e.type === 'chromebook' &&
          (e.code.toLowerCase().includes(q) || (e.wmac ?? '').toLowerCase().includes(q))
      ) ?? null
    );
  }, [quickCode, equipments]);

  const inspectedEquipment =
    quickMatch ?? (selectedSlotId ? equipmentById.get(selectedSlotId) ?? null : null);

  const inspectedAssignment = inspectedEquipment
    ? inspectedEquipment.currentAssignmentId
      ? assignmentById.get(inspectedEquipment.currentAssignmentId) ?? null
      : inspectedEquipment.fixedOwnerAssignmentId
        ? assignmentById.get(inspectedEquipment.fixedOwnerAssignmentId) ?? null
        : null
    : null;

  const totalBase = Math.max(kpis.totalChromes, 1);
  const utilizationPct = Math.round(((kpis.fixedInUse + kpis.reserveInUse) / totalBase) * 100);

  const handleReturn = async (equipmentId: string, restoreFixed: boolean) => {
    if (busyEquipmentId) return;
    setBusyEquipmentId(equipmentId);
    try {
      await onReturnReserveAndRestoreFixed(equipmentId, restoreFixed);
    } finally {
      setBusyEquipmentId(null);
    }
  };

  const handleFinishMaint = async (equipmentId: string) => {
    if (!onFinishMaintenance || busyEquipmentId) return;
    setBusyEquipmentId(equipmentId);
    try {
      await onFinishMaintenance(equipmentId, true);
    } finally {
      setBusyEquipmentId(null);
    }
  };

  const rackFilters: Array<{
    id: RackFilter;
    label: string;
    count: number;
    dot: string;
  }> = [
    { id: 'all', label: 'Todos', count: kpis.totalChromes, dot: 'bg-[#78716C] dark:bg-slate-400' },
    {
      id: 'available',
      label: 'Disponíveis',
      count: kpis.availableChromes,
      dot: 'bg-teal-600 dark:bg-teal-400',
    },
    {
      id: 'fixed_in_use',
      label: 'Kits fixos',
      count: kpis.fixedInUse,
      dot: 'bg-[#005490] dark:bg-sky-400',
    },
    {
      id: 'reserve_in_use',
      label: 'Reservas',
      count: kpis.reserveInUse,
      dot: 'bg-amber-500',
    },
    {
      id: 'maintenance',
      label: 'Manutenção',
      count: kpis.maintenance,
      dot: 'bg-rose-600 dark:bg-rose-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Cabeçalho operacional direto */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-[#161513] dark:text-[#F3F1EC]">
            Resumo
          </h1>
          <p className="mt-0.5 text-sm tabular-nums text-[#57534E] dark:text-[#9CA3AF]">
            {kpis.totalChromes} Chromebooks ({utilizationPct}% em uso) · {availableChargers} de{' '}
            {kpis.totalChargers} carregadores livres
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('reserve', undefined, true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D4CDC2] bg-white px-4 text-sm font-semibold text-[#161513] transition-colors duration-150 hover:border-[#B5ACA0] hover:bg-[#FAF8F4] active:scale-[0.98] dark:border-[#2E3748] dark:bg-[#151921] dark:text-[#F3F1EC] dark:hover:bg-[#1D2330]"
          >
            Emprestar reserva
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fixed', undefined, true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#163A6B] active:scale-[0.98] dark:bg-[#2B7CD3] dark:hover:bg-[#3B8CE3]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Entregar kit fixo
          </button>
        </div>
      </div>

      {/* Reservas em atraso — prioridade máxima acima do mapa */}
      {overdueReserves.length > 0 && (
        <section role="region" aria-label="Empréstimos reserva em atraso" className="space-y-2.5">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 className="text-sm font-bold text-rose-900 dark:text-rose-300">
              Reservas em atraso ({overdueReserves.length})
            </h2>
            <span className="text-xs text-rose-700 dark:text-rose-400">
              Entregues em dias anteriores
            </span>
          </div>

          <div className="divide-y divide-rose-200/80 overflow-hidden rounded-xl border border-rose-300/80 bg-rose-50/75 dark:divide-rose-900/50 dark:border-rose-900/70 dark:bg-rose-950/30">
            {overdueReserves.map(({ assignment: asg, daysOverdue }) => {
              const eq = equipmentById.get(asg.equipmentId);
              const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);
              return (
                <div
                  key={asg.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-rose-200/70 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-950 dark:bg-rose-950 dark:text-rose-300">
                        {code}
                      </span>
                      <span className="text-sm font-semibold text-[#161513] dark:text-[#F3F1EC]">
                        {asg.borrowerName}
                      </span>
                      <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white dark:bg-rose-500">
                        {daysOverdue} dia(s) em atraso
                      </span>
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-[#57534E] dark:text-[#9CA3AF]">
                      {asg.classOrSector || 'Sem turma'} — entregue em{' '}
                      {formatDateTimeBR(asg.deliveredAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      disabled={!eq}
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-900 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800/80 dark:bg-[#151921] dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      Abrir ficha
                    </button>
                    <button
                      type="button"
                      disabled={busyEquipmentId === asg.equipmentId}
                      onClick={() => void handleReturn(asg.equipmentId, false)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-rose-800 active:scale-[0.98] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      {busyEquipmentId === asg.equipmentId
                        ? 'Devolvendo…'
                        : 'Registrar devolução'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ASSINATURA DO PRODUTO: Balcão Rápido + Mapa Vivo do Carrinho */}
      <section
        aria-label="Mapa vivo do carrinho e balcão rápido"
        className="overflow-hidden rounded-xl border border-[#E4DFD6] bg-white dark:border-[#242B37] dark:bg-[#151921]"
      >
        {/* Barra superior do carrinho: busca de balcão + filtros de estado com contadores */}
        <div className="flex flex-col gap-3 border-b border-[#E4DFD6] bg-[#FAF8F4] p-4 dark:border-[#242B37] dark:bg-[#11151C] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="relative min-w-0 flex-1 lg:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C] dark:text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={quickCode}
                onChange={(e) => {
                  setQuickCode(e.target.value);
                  if (e.target.value.trim()) setSelectedSlotId(null);
                }}
                placeholder="Código, aluno, série ou WMAC…"
                aria-label="Consulta rápida por código do Chromebook ou carregador"
                className="min-h-[42px] w-full rounded-lg border border-[#D4CDC2] bg-white pl-9 pr-8 font-mono text-xs text-[#161513] placeholder:font-sans placeholder:text-[#78716C] focus:border-[#005490] focus:outline-none focus:ring-2 focus:ring-[#005490]/20 dark:border-[#2E3748] dark:bg-[#0C0F14] dark:text-[#F3F1EC] dark:placeholder:text-[#6B7280] dark:focus:border-[#2B7CD3]"
              />
              {quickCode && (
                <button
                  type="button"
                  onClick={() => setQuickCode('')}
                  aria-label="Limpar consulta rápida"
                  className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-[#78716C] hover:bg-[#EDEAE3] hover:text-[#161513] dark:hover:bg-[#1D2330] dark:hover:text-[#F3F1EC]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              aria-label="Ler QR Code no balcão rápido"
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D4CDC2] bg-white px-3 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#EDEAE3]/60 dark:border-[#2E3748] dark:bg-[#151921] dark:text-[#F3F1EC] dark:hover:bg-[#1D2330]"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Ler QR</span>
            </button>
          </div>

          {/* Filtros de estado (substituem o template genérico de 4 caixas KPI) */}
          <div
            role="group"
            aria-label="Filtrar mapa do carrinho por status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {rackFilters.map((f) => {
              const active = rackFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRackFilter(f.id)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-[#2B7CD3] dark:bg-[#2B7CD3] dark:text-white'
                      : 'border-[#E4DFD6] bg-white text-[#57534E] hover:border-[#CFC8BC] hover:text-[#161513] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#9CA3AF] dark:hover:border-[#374151] dark:hover:text-[#F3F1EC]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${active ? 'bg-white/90' : f.dot}`}
                    aria-hidden="true"
                  />
                  <span>{f.label}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      active ? 'text-white/90' : 'text-[#161513] dark:text-[#F3F1EC]'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grade tátil de baias numeradas do carrinho (001–020+) */}
        <div className="p-4">
          {chromebooksSorted.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D4CDC2] py-8 text-center text-sm text-[#57534E] dark:border-[#2E3748] dark:text-[#9CA3AF]">
              Nenhum Chromebook cadastrado ainda.{' '}
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="font-semibold text-[#005490] hover:underline dark:text-[#60A5FA]"
              >
                Ir ao inventário
              </button>
            </div>
          ) : visibleSlots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D4CDC2] py-6 text-center text-xs text-[#57534E] dark:border-[#2E3748] dark:text-[#9CA3AF]">
              Nenhum Chromebook corresponde a este filtro.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-10">
              {visibleSlots.slice(0, 40).map((eq) => {
                const asgId = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
                const asg = asgId ? assignmentById.get(asgId) : undefined;
                const style = SLOT_STYLE_BY_STATUS[eq.status];
                const isInspected = inspectedEquipment?.id === eq.id;
                const shortSub =
                  eq.status === 'available'
                    ? 'Livre'
                    : eq.status === 'maintenance'
                      ? 'Reparo'
                      : asg
                        ? firstName(asg.borrowerName)
                        : 'Em uso';

                return (
                  <button
                    key={eq.id}
                    type="button"
                    aria-pressed={isInspected}
                    title={`${getEquipmentLabel(eq)} — ${getStatusLabel(eq.status)}${asg ? ` (${asg.borrowerName})` : ''}`}
                    onClick={() =>
                      setSelectedSlotId((cur) => (cur === eq.id ? null : eq.id))
                    }
                    className={`group flex min-h-[58px] flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-all duration-150 hover:-translate-y-px active:scale-[0.98] ${style.tile} ${
                      isInspected ? style.activeRing : ''
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span
                        className={`truncate font-mono text-xs font-bold tabular-nums ${style.code}`}
                      >
                        {eq.code}
                      </span>
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`}
                        aria-hidden="true"
                      />
                    </div>
                    <span className={`truncate text-[11px] font-medium ${style.sub}`}>
                      {shortSub}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {visibleSlots.length > 40 && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => onNavigate('inventory', rackFilter === 'all' ? undefined : rackFilter)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#005490] hover:underline dark:text-[#60A5FA]"
              >
                Ver todos os {visibleSlots.length} no inventário
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Dock de Ação Instantânea (abre ao digitar código ou clicar em qualquer baia) */}
          {(inspectedEquipment || quickCode.trim()) && (
            <div className="mt-4 rounded-lg border border-[#D4CDC2] bg-[#FAF8F4] px-4 py-3 dark:border-[#2E3748] dark:bg-[#0E1116]">
              {inspectedEquipment ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white dark:bg-[#1E293B] dark:text-[#60A5FA]">
                      {inspectedEquipment.type === 'chromebook' ? (
                        <Laptop className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <PlugZap className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#161513] dark:text-[#F3F1EC]">
                          {getEquipmentLabel(inspectedEquipment)}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${getStatusBadgeClasses(
                            inspectedEquipment.status
                          )}`}
                        >
                          {getStatusLabel(inspectedEquipment.status)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-[#57534E] dark:text-[#9CA3AF]">
                        {inspectedAssignment
                          ? `${inspectedAssignment.borrowerName}${inspectedAssignment.classOrSector ? ` · ${inspectedAssignment.classOrSector}` : ''}${inspectedAssignment.ra ? ` · RA ${inspectedAssignment.ra}` : ''}`
                          : `${inspectedEquipment.model}${inspectedEquipment.wmac ? ` · ${inspectedEquipment.wmac}` : ''}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {inspectedEquipment.type === 'chromebook' &&
                      inspectedEquipment.status === 'available' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('fixed', undefined, true, inspectedEquipment.code)
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 text-xs font-semibold text-white hover:bg-[#163A6B] dark:bg-[#2B7CD3] dark:hover:bg-[#3B8CE3]"
                          >
                            Entregar fixo
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('reserve', undefined, true, inspectedEquipment.code)
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D4CDC2] bg-white px-3 text-xs font-semibold text-[#161513] hover:bg-[#EDEAE3]/60 dark:border-[#2E3748] dark:bg-[#151921] dark:text-[#F3F1EC] dark:hover:bg-[#1D2330]"
                          >
                            Emprestar reserva
                          </button>
                        </>
                      )}
                    {inspectedEquipment.type === 'chromebook' &&
                      inspectedEquipment.status === 'reserve_in_use' && (
                        <button
                          type="button"
                          disabled={busyEquipmentId === inspectedEquipment.id}
                          onClick={() =>
                            void handleReturn(
                              inspectedEquipment.id,
                              Boolean(inspectedAssignment?.linkedFixedEquipmentId)
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Devolver agora
                        </button>
                      )}
                    {inspectedEquipment.type === 'chromebook' &&
                      inspectedEquipment.status === 'fixed_in_use' &&
                      inspectedAssignment &&
                      onRequestFixedReturn && (
                        <button
                          type="button"
                          onClick={() => onRequestFixedReturn(inspectedAssignment)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Termo de devolução
                        </button>
                      )}
                    {inspectedEquipment.status === 'maintenance' && onFinishMaintenance && (
                      <button
                        type="button"
                        disabled={busyEquipmentId === inspectedEquipment.id}
                        onClick={() => void handleFinishMaint(inspectedEquipment.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Finalizar manutenção
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenEquipment(inspectedEquipment)}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#D4CDC2] bg-white px-3 text-xs font-semibold text-[#161513] hover:bg-[#EDEAE3]/60 dark:border-[#2E3748] dark:bg-[#151921] dark:text-[#F3F1EC] dark:hover:bg-[#1D2330]"
                    >
                      Abrir ficha
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSlotId(null);
                        setQuickCode('');
                      }}
                      aria-label="Fechar prévia do equipamento"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#78716C] hover:bg-[#EDEAE3] hover:text-[#161513] dark:hover:bg-[#1D2330] dark:hover:text-[#F3F1EC]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E] dark:text-[#9CA3AF]">
                  <span>Nenhum equipamento encontrado para &ldquo;{quickCode.trim()}&rdquo;.</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="font-semibold text-[#005490] hover:underline dark:text-[#60A5FA]"
                  >
                    Ir ao inventário cadastrar
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hairline proporcional de ocupação no rodapé da bancada */}
        {kpis.totalChromes > 0 && (
          <div className="flex h-1.5 w-full overflow-hidden bg-[#EDEAE3] dark:bg-[#0C0F14]" aria-hidden="true">
            {kpis.availableChromes > 0 && (
              <div
                className="bg-teal-600 transition-all duration-300 dark:bg-teal-400"
                style={{ width: `${(kpis.availableChromes / totalBase) * 100}%` }}
              />
            )}
            {kpis.fixedInUse > 0 && (
              <div
                className="bg-[#005490] transition-all duration-300 dark:bg-sky-400"
                style={{ width: `${(kpis.fixedInUse / totalBase) * 100}%` }}
              />
            )}
            {kpis.reserveInUse > 0 && (
              <div
                className="bg-amber-500 transition-all duration-300"
                style={{ width: `${(kpis.reserveInUse / totalBase) * 100}%` }}
              />
            )}
            {kpis.maintenance > 0 && (
              <div
                className="bg-rose-600 transition-all duration-300 dark:bg-rose-400"
                style={{ width: `${(kpis.maintenance / totalBase) * 100}%` }}
              />
            )}
          </div>
        )}
      </section>

      {/* Grid operacional de 2 colunas no desktop */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Coluna principal: Trocas + Pendências */}
        <div className="space-y-6 lg:col-span-7">
          {/* Trocas em andamento */}
          <section className="space-y-2.5">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
              <h2 className="text-sm font-bold text-[#161513] dark:text-[#F3F1EC]">
                Trocas em andamento
                <span className="ml-2 font-mono text-xs font-medium tabular-nums text-[#78716C] dark:text-[#9CA3AF]">
                  {activeLinkedSwaps.length}
                </span>
              </h2>
              <span className="text-xs text-[#78716C] dark:text-[#9CA3AF]">
                Fixo em reparo com reserva substituto
              </span>
            </div>

            {activeLinkedSwaps.length === 0 ? (
              <div className="rounded-xl border border-[#E4DFD6] bg-white px-4 py-5 text-center text-sm text-[#78716C] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#9CA3AF]">
                Nenhuma substituição ativa no momento.
              </div>
            ) : (
              <div className="divide-y divide-[#E4DFD6] overflow-hidden rounded-xl border border-[#E4DFD6] bg-white dark:divide-[#242B37] dark:border-[#242B37] dark:bg-[#151921]">
                {activeLinkedSwaps.map((swap) => {
                  const reserveEq = equipmentById.get(swap.equipmentId);
                  const fixedEq = swap.linkedFixedEquipmentId
                    ? equipmentById.get(swap.linkedFixedEquipmentId)
                    : undefined;
                  const reserveCode = reserveEq?.code ?? extractEquipmentCode(swap.equipmentId);
                  const fixedCode =
                    fixedEq?.code ?? extractEquipmentCode(swap.linkedFixedEquipmentId ?? '');

                  return (
                    <div
                      key={swap.id}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#161513] dark:text-[#F3F1EC]">
                            {swap.borrowerName}
                          </span>
                          {swap.classOrSector && (
                            <span className="text-xs text-[#78716C] dark:text-[#9CA3AF]">
                              {swap.classOrSector}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => fixedEq && onOpenEquipment(fixedEq)}
                            className="inline-flex min-h-[30px] items-center rounded-md border border-rose-200 bg-rose-50 px-2 font-mono font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300"
                          >
                            Fixo {fixedCode}
                          </button>
                          <ArrowRight className="h-3 w-3 text-[#78716C]" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => reserveEq && onOpenEquipment(reserveEq)}
                            className="inline-flex min-h-[30px] items-center rounded-md border border-amber-200 bg-amber-50 px-2 font-mono font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300"
                          >
                            Reserva {reserveCode}
                          </button>
                          <span className="tabular-nums text-[#78716C] dark:text-[#9CA3AF]">
                            {formatRelativeTimeBR(swap.deliveredAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:shrink-0">
                        <button
                          type="button"
                          disabled={busyEquipmentId === swap.equipmentId}
                          onClick={() => void handleReturn(swap.equipmentId, true)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#163A6B] active:scale-[0.98] disabled:opacity-50 dark:bg-[#2B7CD3] dark:hover:bg-[#3B8CE3]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          {busyEquipmentId === swap.equipmentId
                            ? 'Processando…'
                            : 'Devolver reserva e restaurar fixo'}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteAssignmentPrompt(swap)}
                            title="Excluir registro de troca"
                            aria-label={`Excluir registro de troca de ${swap.borrowerName}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E4DFD6] bg-white text-[#78716C] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-[#242B37] dark:bg-[#151921] dark:text-[#9CA3AF] dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Cadastros pendentes */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-bold text-[#161513] dark:text-[#F3F1EC]">
                Cadastros pendentes
                <span className="ml-2 font-mono text-xs font-medium tabular-nums text-[#78716C] dark:text-[#9CA3AF]">
                  {incompleteAssignments.length}
                </span>
              </h2>
              {incompleteAssignments.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory', 'all')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#005490] hover:underline dark:text-[#60A5FA]"
                >
                  Ver inventário
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {incompleteAssignments.length === 0 ? (
              <div className="rounded-xl border border-[#E4DFD6] bg-white px-4 py-5 text-center text-sm text-[#78716C] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#9CA3AF]">
                Todos os cadastros ativos estão completos.
              </div>
            ) : (
              <div className="divide-y divide-[#E4DFD6] overflow-hidden rounded-xl border border-[#E4DFD6] bg-white dark:divide-[#242B37] dark:border-[#242B37] dark:bg-[#151921]">
                {incompleteAssignments.slice(0, 8).map((asg) => {
                  const eq = equipmentById.get(asg.equipmentId);
                  const tags = getIncompleteTags(asg);
                  const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);

                  return (
                    <div
                      key={asg.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#1B212C]"
                    >
                      <button
                        type="button"
                        onClick={() => eq && onOpenEquipment(eq)}
                        className="flex min-h-[44px] min-w-0 flex-1 items-start gap-3 text-left"
                      >
                        <span className="mt-0.5 rounded bg-[#EDEAE3] px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-[#0B1F3A] dark:bg-[#1E2532] dark:text-[#93C5FD]">
                          {code}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <p className="text-sm font-semibold text-[#161513] dark:text-[#F3F1EC]">
                              {asg.borrowerName}
                            </p>
                            {asg.classOrSector && (
                              <span className="text-xs text-[#78716C] dark:text-[#9CA3AF]">
                                {asg.classOrSector}
                              </span>
                            )}
                          </div>
                          <IncompleteTags tags={tags} />
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {onEditAssignment && (
                          <button
                            type="button"
                            onClick={() => onEditAssignment(asg)}
                            title="Completar cadastro"
                            aria-label={`Completar cadastro de ${asg.borrowerName}`}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#D4CDC2] bg-white px-2.5 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#FAF8F4] dark:border-[#2E3748] dark:bg-[#1B212C] dark:text-[#F3F1EC] dark:hover:bg-[#242C3A]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="hidden sm:inline">Completar</span>
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteAssignmentPrompt(asg)}
                            title="Excluir vínculo"
                            aria-label={`Excluir cadastro de ${asg.borrowerName}`}
                            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#78716C] transition-colors hover:bg-rose-50 hover:text-rose-700 dark:text-[#6B7280] dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Coluna secundária: Linha do tempo + Turmas */}
        <div className="space-y-6 lg:col-span-5">
          {/* Últimas movimentações */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#161513] dark:text-[#F3F1EC]">
                <Activity
                  className="h-4 w-4 text-[#005490] dark:text-[#60A5FA]"
                  aria-hidden="true"
                />
                Últimas movimentações
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#78716C] dark:text-[#9CA3AF]">
                {history.length} total
              </span>
            </div>

            {recentHistory.length === 0 ? (
              <div className="rounded-xl border border-[#E4DFD6] bg-white px-4 py-6 text-center text-sm text-[#78716C] dark:border-[#242B37] dark:bg-[#151921] dark:text-[#9CA3AF]">
                As entregas, devoluções e manutenções aparecerão aqui.
              </div>
            ) : (
              <div className="divide-y divide-[#E4DFD6] overflow-hidden rounded-xl border border-[#E4DFD6] bg-white dark:divide-[#242B37] dark:border-[#242B37] dark:bg-[#151921]">
                {recentHistory.map((entry) => {
                  const eq = equipmentById.get(entry.equipmentId);
                  const isMaint =
                    entry.action === 'sent_maintenance' ||
                    entry.action === 'maintenance_finished';
                  const isReturn =
                    entry.action === 'returned' ||
                    entry.action === 'reserve_returned_fixed_restored';

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      disabled={!eq}
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAF8F4] disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-[#1B212C]"
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          isMaint
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            : isReturn
                              ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400'
                              : 'bg-sky-50 text-[#005490] dark:bg-sky-950/60 dark:text-sky-400'
                        }`}
                      >
                        {isMaint ? (
                          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : isReturn ? (
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-medium leading-snug text-[#161513] dark:text-[#E5E7EB]">
                          {entry.details}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#78716C] dark:text-[#6B7280]">
                          {formatRelativeTimeBR(entry.timestamp)} · {formatDateTimeBR(entry.timestamp)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Turmas / setores com equipamentos ativos */}
          {topClasses.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-[#161513] dark:text-[#F3F1EC]">
                  Equipamentos por turma ou setor
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-xs font-semibold text-[#005490] hover:underline dark:text-[#60A5FA]"
                >
                  Relatórios
                </button>
              </div>
              <div className="divide-y divide-[#E4DFD6] overflow-hidden rounded-xl border border-[#E4DFD6] bg-white dark:divide-[#242B37] dark:border-[#242B37] dark:bg-[#151921]">
                {topClasses.map(([className, count]) => (
                  <button
                    key={className}
                    type="button"
                    onClick={() =>
                      onNavigate(
                        'inventory',
                        'all',
                        false,
                        undefined,
                        className === 'Sem turma / setor' ? '' : className
                      )
                    }
                    className="flex min-h-[42px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#1B212C]"
                  >
                    <span className="truncate font-medium text-[#161513] dark:text-[#E5E7EB]">
                      {className}
                    </span>
                    <span className="shrink-0 rounded-md bg-[#EDEAE3] px-2 py-0.5 font-mono font-semibold tabular-nums text-[#0B1F3A] dark:bg-[#1E2532] dark:text-[#93C5FD]">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <QrScannerModal
        open={scannerOpen}
        title="Consultar equipamento por QR Code"
        onClose={() => setScannerOpen(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          if (parsed.valid) {
            setQuickCode(parsed.code);
          } else {
            setQuickCode(raw.trim());
          }
        }}
      />
    </div>
  );
};
