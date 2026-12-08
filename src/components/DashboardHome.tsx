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
} from 'lucide-react';
import { normalizeEquipmentCode } from '../shared/schemas/inventory';
import { Assignment, Equipment, EquipmentStatus, HistoryEntry } from '../types';
import {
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
  const [scannerOpen, setScannerOpen] = useState(false);

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((item) => [item.id, item])),
    [assignments]
  );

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

  // Busca instantânea de balcão por código / série / WMAC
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

  const quickMatchAssignment = quickMatch
    ? quickMatch.currentAssignmentId
      ? assignmentById.get(quickMatch.currentAssignmentId) ?? null
      : quickMatch.fixedOwnerAssignmentId
        ? assignmentById.get(quickMatch.fixedOwnerAssignmentId) ?? null
        : null
    : null;

  const totalBase = Math.max(kpis.totalChromes, 1);
  const pctAvail = Math.round((kpis.availableChromes / totalBase) * 100);
  const pctFixed = Math.round((kpis.fixedInUse / totalBase) * 100);
  const pctReserve = Math.round((kpis.reserveInUse / totalBase) * 100);
  const pctMaint = Math.max(0, 100 - pctAvail - pctFixed - pctReserve);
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

  return (
    <div className="space-y-6">
      {/* Cabeçalho com ações diretas */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Resumo
          </h1>
          <p className="mt-1 text-sm tabular-nums text-slate-600 dark:text-slate-400">
            {kpis.totalChromes} Chromebooks ({utilizationPct}% em uso) · {availableChargers} de{' '}
            {kpis.totalChargers} carregadores livres
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('reserve', undefined, true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            Emprestar reserva
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fixed', undefined, true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-anglo-navy px-4 text-sm font-medium text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Entregar kit fixo
          </button>
        </div>
      </div>

      {/* Consulta rápida de balcão (código ou QR) */}
      <section
        aria-label="Consulta rápida de balcão"
        className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
              placeholder="Balcão rápido: digite o código, série ou WMAC (ex.: 001, 010)…"
              aria-label="Consulta rápida por código do Chromebook ou carregador"
              className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-anglo-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700/80 dark:bg-slate-950/60 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-950"
            />
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="Ler QR Code no balcão rápido"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Ler QR</span>
          </button>
        </div>

        {quickCode.trim() && (
          <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-800">
            {quickMatch ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {quickMatch.type === 'chromebook' ? (
                      <Laptop className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <PlugZap className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {getEquipmentLabel(quickMatch)}
                      </span>
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClasses(
                          quickMatch.status
                        )}`}
                      >
                        {getStatusLabel(quickMatch.status)}
                      </span>
                    </div>
                    <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                      {quickMatchAssignment
                        ? `${quickMatchAssignment.borrowerName}${quickMatchAssignment.classOrSector ? ` · ${quickMatchAssignment.classOrSector}` : ''}`
                        : quickMatch.model}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {quickMatch.type === 'chromebook' && quickMatch.status === 'available' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate('fixed', undefined, true, quickMatch.code)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3 text-xs font-medium text-white hover:bg-anglo-blue dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        Entregar fixo
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('reserve', undefined, true, quickMatch.code)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        Emprestar reserva
                      </button>
                    </>
                  )}
                  {quickMatch.type === 'chromebook' &&
                    quickMatch.status === 'reserve_in_use' && (
                      <button
                        type="button"
                        disabled={busyEquipmentId === quickMatch.id}
                        onClick={() =>
                          void handleReturn(
                            quickMatch.id,
                            Boolean(quickMatchAssignment?.linkedFixedEquipmentId)
                          )
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Devolver agora
                      </button>
                    )}
                  {quickMatch.type === 'chromebook' &&
                    quickMatch.status === 'fixed_in_use' &&
                    quickMatchAssignment &&
                    onRequestFixedReturn && (
                      <button
                        type="button"
                        onClick={() => onRequestFixedReturn(quickMatchAssignment)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Termo de devolução
                      </button>
                    )}
                  {quickMatch.status === 'maintenance' && onFinishMaintenance && (
                    <button
                      type="button"
                      disabled={busyEquipmentId === quickMatch.id}
                      onClick={() => void handleFinishMaint(quickMatch.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Finalizar manutenção
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenEquipment(quickMatch)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Abrir ficha
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Nenhum equipamento encontrado para &ldquo;{quickCode.trim()}&rdquo;.</span>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="font-medium text-anglo-primary hover:underline dark:text-blue-400"
                >
                  Ir ao inventário cadastrar
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Faixa de métricas + barra de saúde da frota */}
      <section
        aria-label="Situação dos equipamentos"
        className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid grid-cols-2 divide-y divide-slate-200/80 dark:divide-slate-800 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <button
            type="button"
            onClick={() => onNavigate('inventory', 'available')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50/90 dark:hover:bg-slate-800/60"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              Disponíveis
            </span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {kpis.availableChromes}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {pctAvail}% de {kpis.totalChromes} máquinas
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="flex flex-col items-start border-l border-slate-200/80 px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50/90 dark:border-slate-800 dark:hover:bg-slate-800/60 lg:border-l-0"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
              Kits fixos
            </span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-50">
              {kpis.fixedInUse}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {pctFixed}% em uso anual
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reserve')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50/90 dark:hover:bg-slate-800/60"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
              Reservas
            </span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
              {kpis.reserveInUse}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {overdueReserves.length > 0
                ? `${overdueReserves.length} em atraso`
                : 'empréstimos ativos'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory', 'maintenance')}
            className="flex flex-col items-start border-l border-slate-200/80 px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50/90 dark:border-slate-800 dark:hover:bg-slate-800/60 lg:border-l-0"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
              Manutenção
            </span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-rose-700 dark:text-rose-400">
              {kpis.maintenance}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {pctMaint}% em reparo técnico
            </span>
          </button>
        </div>

        {/* Barra visual proporcional da frota */}
        {kpis.totalChromes > 0 && (
          <div className="border-t border-slate-200/80 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <div
              className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              aria-hidden="true"
            >
              {kpis.availableChromes > 0 && (
                <div
                  className="bg-emerald-500 transition-all duration-300"
                  style={{ width: `${(kpis.availableChromes / totalBase) * 100}%` }}
                />
              )}
              {kpis.fixedInUse > 0 && (
                <div
                  className="bg-blue-600 transition-all duration-300 dark:bg-blue-500"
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
                  className="bg-rose-500 transition-all duration-300"
                  style={{ width: `${(kpis.maintenance / totalBase) * 100}%` }}
                />
              )}
            </div>
          </div>
        )}
      </section>

      {/* Reservas em atraso (prioridade máxima no topo) */}
      {overdueReserves.length > 0 && (
        <section role="region" aria-label="Empréstimos reserva em atraso" className="space-y-3">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 className="text-base font-semibold text-rose-900 dark:text-rose-300">
              Reservas em atraso ({overdueReserves.length})
            </h2>
            <span className="text-xs text-rose-700 dark:text-rose-400">
              Entregues em dias anteriores
            </span>
          </div>

          <div className="divide-y divide-rose-200/70 overflow-hidden rounded-xl border border-rose-200 bg-rose-50/50 dark:divide-rose-900/50 dark:border-rose-900/60 dark:bg-rose-950/25">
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
                      <span className="font-mono text-xs font-semibold text-rose-900 dark:text-rose-300">
                        {code}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {asg.borrowerName}
                      </span>
                      <span className="rounded-md bg-rose-100 px-2 py-0.5 text-xs font-medium tabular-nums text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                        {daysOverdue} dia(s) em atraso
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {asg.classOrSector || 'Sem turma'} — entregue em{' '}
                      {formatDateTimeBR(asg.deliveredAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      disabled={!eq}
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-rose-200 bg-white px-3 text-xs font-medium text-rose-900 transition-colors duration-150 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800/70 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      Abrir ficha
                    </button>
                    <button
                      type="button"
                      disabled={busyEquipmentId === asg.equipmentId}
                      onClick={() => void handleReturn(asg.equipmentId, false)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-rose-800 active:scale-[0.98] disabled:opacity-50"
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

      {/* Grid operacional de 2 colunas no desktop */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Coluna principal: Trocas + Pendências */}
        <div className="space-y-6 lg:col-span-7">
          {/* Trocas em andamento */}
          <section className="space-y-2.5">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Trocas em andamento
                <span className="ml-2 text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                  {activeLinkedSwaps.length}
                </span>
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Fixo em reparo com reserva substituto
              </span>
            </div>

            {activeLinkedSwaps.length === 0 ? (
              <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Nenhuma substituição ativa no momento.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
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
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {swap.borrowerName}
                          </span>
                          {swap.classOrSector && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {swap.classOrSector}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => fixedEq && onOpenEquipment(fixedEq)}
                            className="inline-flex min-h-[32px] items-center rounded-md border border-rose-200 bg-rose-50 px-2 font-mono font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300"
                          >
                            Fixo {fixedCode}
                          </button>
                          <button
                            type="button"
                            onClick={() => reserveEq && onOpenEquipment(reserveEq)}
                            className="inline-flex min-h-[32px] items-center rounded-md border border-amber-200 bg-amber-50 px-2 font-mono font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300"
                          >
                            Reserva {reserveCode}
                          </button>
                          <span className="tabular-nums text-slate-500 dark:text-slate-400">
                            {formatRelativeTimeBR(swap.deliveredAt)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:shrink-0">
                        <button
                          type="button"
                          disabled={busyEquipmentId === swap.equipmentId}
                          onClick={() => void handleReturn(swap.equipmentId, true)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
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
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors duration-150 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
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
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cadastros pendentes
                <span className="ml-2 text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                  {incompleteAssignments.length}
                </span>
              </h2>
              {incompleteAssignments.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-anglo-primary hover:underline dark:text-blue-400"
                >
                  Ver inventário
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {incompleteAssignments.length === 0 ? (
              <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Todos os cadastros ativos estão completos.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {incompleteAssignments.slice(0, 8).map((asg) => {
                  const eq = equipmentById.get(asg.equipmentId);
                  const tags = getIncompleteTags(asg);
                  const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);

                  return (
                    <div
                      key={asg.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 transition-colors duration-150 hover:bg-slate-50/90 dark:hover:bg-slate-800/60"
                    >
                      <button
                        type="button"
                        onClick={() => eq && onOpenEquipment(eq)}
                        className="flex min-h-[44px] min-w-0 flex-1 items-start gap-3 text-left"
                      >
                        <span className="mt-0.5 w-12 shrink-0 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {code}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {asg.borrowerName}
                            </p>
                            {asg.classOrSector && (
                              <span className="text-xs text-slate-500 dark:text-slate-400">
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
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
                            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-400 transition-colors duration-150 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-500 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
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

        {/* Coluna secundária: Atividade recente + Turmas ativas */}
        <div className="space-y-6 lg:col-span-5">
          {/* Últimas movimentações */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Activity className="h-4 w-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                Últimas movimentações
              </h2>
              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {history.length} total
              </span>
            </div>

            {recentHistory.length === 0 ? (
              <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                As entregas, devoluções e manutenções aparecerão aqui.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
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
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/90 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-800/60"
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          isMaint
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            : isReturn
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-blue-50 text-anglo-navy dark:bg-blue-950/60 dark:text-blue-400'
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
                        <p className="line-clamp-2 text-xs font-medium leading-snug text-slate-800 dark:text-slate-200">
                          {entry.details}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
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
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Equipamentos por turma ou setor
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="text-xs font-medium text-anglo-primary hover:underline dark:text-blue-400"
                >
                  Relatórios
                </button>
              </div>
              <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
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
                    className="flex min-h-[42px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/60"
                  >
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {className}
                    </span>
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-300">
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
